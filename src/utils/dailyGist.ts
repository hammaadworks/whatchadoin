/**
 * Daily Gist (design log D48-D49, section 33): the one end-of-day screen, as data.
 * Pure: no browser or storage imports, so the app, WebMCP and the MCP server all build the same gist.
 * Dates are local 'YYYY-MM-DD' strings; callers pass today from their own local-date helper.
 */
import type { Habit, QuickTask, Routine } from '../types/routine';
import type { NoteItem } from '../types/schema';
import { getBundleVisibility, getEffectiveHabitBlocks } from '../utils.ts';
import { appendEntry, JOURNAL_INTRO, journalMemoId, journalTitle } from './journal.ts';
import { addDays, todayYmd, weekdayOf, weekStartOf, ymdLocal } from './localDate.ts';
import { counterMetOn } from './counterModel.ts';
import { isMilestonePublic, isPublicItem, type PublicMilestones } from './publicItems.ts';
import { templateFor, templateForDay } from './templateDay.ts';
import { counterActiveDays, counterPeriodActive, counterShowsOn } from './counterScope.ts';
import { stepLabels, stepsDone, withStepsDone } from './habitSteps.ts';
import type { CounterItem } from '../types/counter';

export interface GistHabit {
    id: string;
    name: string;
    weekly: boolean;
    /** Minutes from midnight of the habit's first block in the day's template, null when unscheduled. */
    startTime: number | null;
    /** Minutes from midnight when that first block ends, null when unscheduled. */
    endTime: number | null;
    done: boolean;
    /** Weekly habits: the date this week it was ticked (may be another day). */
    doneOn: string | null;
    /** Every day it is ticked in its period (weekly: this week; daily: today or nothing); unticking clears them all. */
    doneDays: string[];
    /** Weekdays it is planned on (0 = Sunday); empty = every day. */
    days: number[];
}

export interface GistCarry {
    habitId: string;
    name: string;
    /** Past dates still not done, newest first. */
    dates: string[];
    /** Past dates marked done late on the gist's date (kept visible so a wrong tap can be undone). */
    lateToday: string[];
    /** A habit with steps: per missed date, the steps still open (only when some were done that day). */
    stepsLeft?: Record<string, string[]>;
}

export interface GistMilestone {
    key: string;
    date: string;
    tag: string;
    title: string;
    desc: string;
}

export interface DailyGist {
    date: string;
    routineId: string;
    routineName: string;
    /** Habits plus the Gist's counters (today only), his ask 2026-12-09: one complete score. */
    score: { done: number; total: number };
    habitScore: { done: number; total: number };
    habits: GistHabit[];
    carriedOver: GistCarry[];
    tasks: Array<{ id: string; name: string }>;
    milestones: { due: GistMilestone[]; upcoming: GistMilestone[] };
    money: { monthEarned: number; monthTarget: number };
    counterIds: string[];
    /** The month note the journal appends to ("Journal — December 2026"), section 38. */
    journalNote: string;
    journalHabitId: string | null;
    tomorrow: { date: string; firstBlock: { name: string; startTime: number } | null; special: string[] };
}

export interface GistSource {
    routine: Routine;
    tasks?: QuickTask[];
    milestones?: Record<string, string>;
    milestonesDone?: Record<string, string>;
    coins?: { entries?: Array<{ year?: number; month?: number; amount?: unknown; isPublic?: boolean }>; targets?: Record<string, number> };
    counters?: CounterItem[];
    /** every routine, for a routine counter's active days (D107); absent = just `routine` */
    routines?: Routine[];
    /** Public Mode: only public items (habits, tasks, milestones, coins, counters, schedule), his one rule (D108) */
    publicOnly?: boolean;
    milestonesPublic?: PublicMilestones;
}

type DayLogs = Record<string, Record<string, boolean>>;

const DAY_WORD = /\b(sun|mon|tue|wed|thu|fri|sat)(?:days?|nesdays?|urdays?|rsdays?|sdays?)?\b/gi;

// ---------- habits ----------

export function habitsOf(routine: Routine | null | undefined): Habit[] {
    const h = routine?.habits;
    if (!h) return [];
    return Array.isArray(h) ? h : [...(h.daily || []), ...(h.weekly || [])];
}

export const isWeeklyHabit = (h: Habit) => h.type === 'weekly' || h.cadence === 'weekly';

/** D49: missed habits carry over until done. Weekly habits and time-bound ones (carryOver: false) never do. */
export const carriesOver = (h: Habit) => h.carryOver !== false && !isWeeklyHabit(h);


export { templateFor };

/** A template block stands for the habit it is linked to (utils/templateBlocks). */
const blockIsHabit = (b: { habitId?: string }, h: Habit) => b.habitId === h.id;

/** No weekday: a habit whose chosen templates are not used on any day. */
const NEVER = [-1];

/** The templates a habit is limited to, or null when it is not limited ('all', none, or only templates that no longer exist). */
function explicitTemplateIds(h: Habit, routine: Routine): string[] | null {
    const raw = Array.isArray(h.templateIds) && h.templateIds.length ? h.templateIds : (typeof h.templateId === 'string' && h.templateId ? [h.templateId] : []);
    if (!raw.length || raw.includes('all')) return null;
    const existing = new Set((routine.templates || []).map(t => t.id));
    const ids = raw.filter(id => existing.has(id));
    return ids.length ? ids : null;
}

/**
 * The one rule for "is this habit planned for this template?" (habit list, calendar, Daily Gist all agree):
 * its chosen templates if it has any; else the weekdays it is planned for (targetDays, the days whose template
 * schedules it, day words in its name) mapped to their templates; else every template.
 */
export function habitOnTemplate(h: Habit, routine: Routine, templateId: string | null | undefined): boolean {
    if (!templateId) return true;
    const ids = explicitTemplateIds(h, routine);
    if (ids) return ids.includes(templateId);
    const days = habitDays(h, routine);
    return days.length === 0 || days.some(d => templateForDay(routine, d)?.id === templateId);
}

/** D90: a bundle belongs to a template only when the bundle itself is placed on it (not when one of its habits is). */
export function bundleOnTemplate(bundle: { id: string }, routine: Routine, templateId: string | null | undefined): boolean {
    if (!templateId) return true;
    const t = (routine.templates || []).find(x => x.id === templateId);
    return !!t && (t.blocks || []).some((b: any) => b.isBundle && b.bundleId === bundle.id);
}

/** D88/D92: the chip on an item in "Other templates": its template names, and "on no day" when no weekday uses them. */
export function placementLabel(routine: Routine, isOn: (templateId: string) => boolean): string {
    const on = (routine.templates || []).filter(t => isOn(t.id));
    const onSomeDay = [0, 1, 2, 3, 4, 5, 6].some(d => { const t = templateForDay(routine, d); return !!t && on.some(x => x.id === t.id); });
    if (!on.length) return 'on no day';
    const names = on.map(t => t.name || 'Untitled').join(', ');
    return onSomeDay ? names : `${names} · on no day`;
}

/**
 * Planned weekdays (0 = Sunday); empty = every day. Daily habits: targetDays only.
 * Weekly habits: targetDays, else the weekdays whose template schedules the habit, else day words in the name or
 * description ("Saum Mon+Thu", "Sunday, in the Weekly Slot").
 */
export function habitDays(h: Habit, routine: Routine): number[] {
    const ids = explicitTemplateIds(h, routine);
    if (ids) {
        const days = [0, 1, 2, 3, 4, 5, 6].filter(d => { const t = templateForDay(routine, d); return !!t && ids.includes(t.id); });
        return days.length === 7 ? [] : days.length ? days : NEVER;
    }
    if (Array.isArray(h.targetDays) && h.targetDays.length > 0) return h.targetDays;
    if (!isWeeklyHabit(h)) return [];
    const scheduled = [0, 1, 2, 3, 4, 5, 6].filter(d => getEffectiveHabitBlocks(templateForDay(routine, d)?.blocks || []).some(b => blockIsHabit(b, h)));
    if (scheduled.length) return scheduled.length === 7 ? [] : scheduled;
    for (const text of [h.name, typeof h.desc === 'string' ? h.desc : '']) {
        const days = [...String(text || '').matchAll(DAY_WORD)].map(m => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(m[1]!.toLowerCase()));
        if (days.length) return [...new Set(days)].sort();
    }
    return [];
}

/** The one rule for "is this habit planned on this date?" (see habitOnTemplate). */
export const dueOn = (h: Habit, routine: Routine, date: string) => {
    const from = createdOn(h);
    if (from && date < from) return false; // a habit added mid-routine starts the day it was added (D74)
    const days = habitDays(h, routine);
    return days.length === 0 || days.includes(weekdayOf(date));
};

const isDone = (logs: DayLogs | undefined, date: string, id: string) => logs?.[date]?.[id] === true;

/** The week holding `date`, from the "Week starts on" day, like counters (D114). */
function weekDates(date: string): string[] {
    const start = weekStartOf(date);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** The habit's first day: its startDate, else the date in an app id ("rg-<ms>"), else null (= the routine's start). */
export function createdOn(h: Habit): string | null {
    if (typeof h.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h.startDate)) return h.startDate;
    const m = /^rg-(\d{13})$/.exec(h.id);
    return m ? ymdLocal(new Date(Number(m[1]))) : null;
}

function carriedOver(routine: Routine, habits: Habit[], date: string): GistCarry[] {
    const start = typeof routine.start === 'string' ? routine.start : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || start >= date) return [];
    const yesterday = addDays(date, -1);
    const last = typeof routine.end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(routine.end) && routine.end < yesterday ? routine.end : yesterday;
    const logs = routine.dailyLogs;
    const late = routine.lateDone || {};
    const out: GistCarry[] = [];
    for (const h of habits.filter(carriesOver)) {
        const made = createdOn(h);
        const from = made && made > start ? made : start;
        const dates: string[] = [];
        const lateToday: string[] = [];
        for (let d = last; d >= from; d = addDays(d, -1)) {
            if (!dueOn(h, routine, d)) continue;
            const at = late[d]?.[h.id];
            if (at && ymdLocal(new Date(at)) === date) lateToday.push(d);
            else if (!isDone(logs, d, h.id)) dates.push(d);
        }
        const labels = stepLabels(h);
        const stepsLeft: Record<string, string[]> = {};
        if (labels.length) for (const d of dates) {
            const done = stepsDone(routine, d, h);
            if (done.length) stepsLeft[d] = labels.filter(l => !done.includes(l));
        }
        if (dates.length || lateToday.length) out.push({ habitId: h.id, name: h.name, dates, lateToday, ...(Object.keys(stepsLeft).length ? { stepsLeft } : {}) });
    }
    return out;
}

// ---------- milestones ----------

/** Stable key for one milestone block: its date plus a hash of its text (the strings are never rewritten). */
export function milestoneKey(date: string, block: string): string {
    let h = 5381;
    const s = block.trim();
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return `${date}#${h.toString(36)}`;
}

function parseBlock(date: string, block: string): GistMilestone & { done: boolean } {
    // Same shapes as utils/milestoneHelpers parseMilestoneBlock ("**@Tag** - **Name**" or "**Name**"); that module is browser-only.
    const tagged = block.match(/^\*\*@([^*]+)\*\*\s*-\s*\*\*([^*]+)\*\*(?:\s*\n([\s\S]*))?$/);
    const plain = block.match(/^\*\*([^*]+)\*\*(?:\s*\n([\s\S]*))?$/);
    const rawName = tagged ? tagged[2]! : plain ? plain[1]! : block;
    const desc = (tagged ? tagged[3] : plain ? plain[2] : '') || '';
    return {
        key: milestoneKey(date, block),
        date,
        tag: tagged ? tagged[1]!.trim() : '',
        title: rawName.replace(/^\[(x| )\]\s*/, '').trim(),
        desc: desc.trim().replace(/ {2}\n/g, '\n'),
        done: rawName.startsWith('[x] ')
    };
}

function milestonesFor(src: GistSource, date: string) {
    const doneMap = src.milestonesDone || {};
    const horizon = addDays(date, 7);
    const due: GistMilestone[] = [];
    const upcoming: GistMilestone[] = [];
    for (const d of Object.keys(src.milestones || {}).sort()) {
        if (d > horizon) continue;
        for (const block of String(src.milestones![d] || '').split('\n\n')) {
            if (!block.trim()) continue;
            if (src.publicOnly && !isMilestonePublic(src.milestonesPublic, d, block.trim())) continue;
            const { done, ...m } = parseBlock(d, block.trim());
            if (d <= date) {
                if (!done && !doneMap[m.key]) due.push(m);
            } else {
                upcoming.push(m);
            }
        }
    }
    return { due, upcoming };
}

// ---------- the gist ----------

/**
 * The Gist's counters: the routine's pinned ones, else its daily ones; only those that show and carry a target on
 * `date` (D107: another routine's counter is hidden; one on another template sits in the Counters pane's fold; one
 * outside its routine's dates has no target), so the Gist, its score and the island agree with the Counters pane.
 */
export function gistCounterIds(routine: Routine, counters: GistSource['counters'] = [], date?: string): string[] {
    const shown = date ? counters.filter(c => counterShowsOn(c, routine, date) && counterPeriodActive(c, [routine], date)) : counters;
    const pins = Array.isArray(routine.gistCounterIds) ? routine.gistCounterIds.filter(id => counters.some(c => c.id === id)) : [];
    return pins.length ? pins.filter(id => shown.some(c => c.id === id)) : shown.filter(c => c.cadence === 'daily').map(c => c.id);
}

export function buildDailyGist(src: GistSource, date: string): DailyGist {
    const routine = src.routine;
    const shows = (item: { isPublic?: unknown }) => !src.publicOnly || isPublicItem(item);
    const all = habitsOf(routine).filter(shows);
    const logs = routine.dailyLogs;
    const week = weekDates(date);

    const blocks = getEffectiveHabitBlocks(templateFor(routine, date)?.blocks || []);
    const firstBlock = (h: Habit) => blocks.filter(b => blockIsHabit(b, h)).sort((a, b) => a.startTime - b.startTime)[0];

    const habits: GistHabit[] = all
        // unscheduled habits first ("sometime today"), then chronological; ties keep the bank order
        .filter(h => dueOn(h, routine, date))
        .map(h => {
            const weekly = isWeeklyHabit(h);
            const doneDays = (weekly ? week : [date]).filter(d => isDone(logs, d, h.id));
            const doneOn = doneDays[0] ?? null;
            const b = firstBlock(h);
            return { id: h.id, name: h.name, weekly, startTime: b ? b.startTime : null, endTime: b ? b.startTime + (Number(b.duration) || 0) : null, done: !!doneOn, doneOn, doneDays, days: habitDays(h, routine) };
        })
        .map((h, i) => ({ h, i }))
        .sort((a, b) => (a.h.startTime ?? -1) - (b.h.startTime ?? -1) || a.i - b.i)
        .map(({ h }) => h);

    const tomorrow = addDays(date, 1);
    const blockShows = (b: { habitId?: string; isBundle?: boolean; bundleId?: string }) => !src.publicOnly || (b.isBundle
        ? !getBundleVisibility((routine.habitBundles || []).find(x => x.id === b.bundleId) as never, habitsOf(routine)).allPrivate
        : all.some(h => blockIsHabit(b, h)));
    const tBlocks = getEffectiveHabitBlocks(templateFor(routine, tomorrow)?.blocks || []).filter(blockShows).sort((a, b) => a.startTime - b.startTime);
    const special = all.filter(h => {
        const days = habitDays(h, routine);
        return days.length > 0 && days.includes(weekdayOf(tomorrow));
    }).map(h => h.name);

    const [y, m] = date.split('-').map(Number);
    const monthEarned = (src.coins?.entries || [])
        .filter(e => e.year === y && e.month === m && shows(e))
        .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

    // A counter keeps only its current period, so it scores today's Gist and no other day's.
    // pins are read from every counter, then private ones drop out (a private pin never brings back the daily ones)
    const counterIds = gistCounterIds(routine, src.counters, date).filter(id => shows((src.counters || []).find(c => c.id === id)!));
    const scoredCounters = date === todayYmd() ? (src.counters || []).filter(c => counterIds.includes(c.id)) : [];
    const countersMet = scoredCounters.filter(c => counterMetOn(c, date, counterActiveDays(c, src.routines || [routine]))).length;

    const journalHabitId = typeof routine.journalHabitId === 'string' && all.some(h => h.id === routine.journalHabitId) ? routine.journalHabitId : null;

    return {
        date,
        routineId: routine.id,
        routineName: routine.name,
        score: { done: habits.filter(h => h.done).length + countersMet, total: habits.length + scoredCounters.length },
        habitScore: { done: habits.filter(h => h.done).length, total: habits.length },
        habits,
        carriedOver: carriedOver(routine, all, date),
        tasks: (src.tasks || []).filter(t => !t.completed && shows(t)).map(t => ({ id: t.id, name: String(t.name ?? (t as { text?: string }).text ?? '') })),
        milestones: milestonesFor(src, date),
        money: { monthEarned, monthTarget: src.publicOnly ? 0 : Number(src.coins?.targets?.[String(y)] || 0) },
        counterIds,
        journalNote: journalTitle(date),
        journalHabitId,
        tomorrow: { date: tomorrow, firstBlock: tBlocks[0] ? { name: tBlocks[0].name, startTime: tBlocks[0].startTime } : null, special }
    };
}

// ---------- writes (pure: return the routine fields to save) ----------

/** map[date] without key id (the day is dropped when it empties); the map itself is not mutated. */
export function dropDayKey<T>(map: Record<string, Record<string, T>> | undefined, date: string, id: string): Record<string, Record<string, T>> {
    const out = { ...(map || {}) };
    if (!out[date] || !(id in out[date]!)) return out;
    const { [id]: _gone, ...rest } = out[date]!;
    if (Object.keys(rest).length) out[date] = rest; else delete out[date];
    return out;
}

type TickFields = Pick<Routine, 'dailyLogs' | 'lateDone' | 'habitProgress' | 'descChecks' | 'doneAt'>;

/**
 * doneAt (D150) after one key is ticked or unticked: a tick keeps a time already there (a repeated tick keeps the
 * first one) or stamps `at`; an untick removes it (the day goes when it empties). The map itself is not mutated.
 */
export function stampDoneAt(map: Routine['doneAt'], date: string, key: string, done: boolean, at: string): Record<string, Record<string, string>> {
    if (!done) return dropDayKey(map, date, key);
    if (map?.[date]?.[key]) return { ...map };
    return { ...(map || {}), [date]: { ...(map?.[date] || {}), [key]: at } };
}

/** When a habit (or a block key) was ticked on a date, as an ISO time; undefined when not ticked or ticked before D150. */
export const doneAtOf = (routine: Pick<Routine, 'doneAt'> | undefined, date: string, key: string): string | undefined => {
    const v = routine?.doneAt?.[date]?.[key];
    return typeof v === 'string' ? v : undefined;
};

/**
 * A doneAt time as the readers show it (D150): 24 h local "HH:MM" plus the stored ISO; `markedOn` = the local day it
 * was ticked when that is not the habit's day (a backfill or a late tick), so "21:00" is never read as that day's time.
 * Absent when not ticked.
 */
export function doneTimeOf(routine: Pick<Routine, 'doneAt'> | undefined, date: string, key: string): { time: string; iso: string; markedOn?: string } | undefined {
    const iso = doneAtOf(routine, date, key);
    const d = iso ? new Date(iso) : null;
    if (!iso || !d || Number.isNaN(d.getTime())) return undefined;
    const day = ymdLocal(d);
    return { time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, iso, ...(day !== date ? { markedOn: day } : {}) };
}

/** `toggle_habit_log` `at` value for "ticked, time unknown": an Undo of a tick saved before D150 never invents one. */
export const NO_TIME = 'none';

/**
 * What an Undo of an untick sends to `toggle_habit_log` to put a tick back as it was (D150): the time it was first
 * ticked (or NO_TIME), and its "done late" mark with its own time.
 */
export function retickInputs(routine: Pick<Routine, 'doneAt' | 'lateDone'> | undefined, date: string, habitId: string): { at: string; late?: true; lateAt?: string } {
    const lateAt = routine?.lateDone?.[date]?.[habitId];
    return { at: doneAtOf(routine, date, habitId) ?? NO_TIME, ...(typeof lateAt === 'string' && lateAt ? { late: true as const, lateAt } : {}) };
}

/** Options of THE tick rule. `at`: when it was ticked (default now); null = ticked but no time is known (an Undo of a pre-D150 tick). `lateAt`: the "done late" time (default `at`, else now). */
export interface TickOpts { late?: boolean; at?: string | null; lateAt?: string; keepSteps?: boolean }

/**
 * THE tick rule (every screen, the in-app assistant and the MCP use it, so no copy goes stale):
 * dailyLogs[date][id] = done; a tick stamps doneAt with when it was ticked (`at`, else now; D150), a late tick stamps
 * lateDone too; an untick clears both and resets that day's step progress. A habit already done keeps its first time.
 * A habit with description steps ticks or unticks all of them too (the steps decide, 2026-12-09); `keepSteps`
 * is for the step tool itself, which already set them.
 */
export function setHabitsDone(routine: Routine, date: string, habitIds: string[], done: boolean, opts: TickOpts = {}): TickFields {
    const logs = { ...((routine.dailyLogs || {}) as DayLogs) };
    logs[date] = { ...(logs[date] || {}) };
    let late = { ...(routine.lateDone || {}) };
    let progress = { ...(routine.habitProgress || {}) } as NonNullable<Routine['habitProgress']>;
    let doneAt = { ...(routine.doneAt || {}) };
    const now = new Date().toISOString();
    const at = opts.at === null ? null : opts.at || now;
    const lateAt = opts.lateAt || at || now;
    for (const id of habitIds) {
        const wasDone = logs[date]![id] === true;
        logs[date]![id] = done;
        if (done && opts.late) late[date] = { ...(late[date] || {}), [id]: lateAt };
        else late = dropDayKey(late, date, id);
        // a fresh tick stamps `at`; a repeated tick keeps the first time and never invents one (old files have none)
        if (!done) doneAt = dropDayKey(doneAt, date, id);
        else if (!wasDone && at) doneAt = { ...doneAt, [date]: { ...(doneAt[date] || {}), [id]: at } };
        if (!done) progress = dropDayKey(progress, date, id);
    }
    let checks = routine.descChecks;
    if (!opts.keepSteps) for (const id of habitIds) {
        const h = habitsOf(routine).find(x => x.id === id);
        const labels = h ? stepLabels(h) : [];
        if (labels.length) checks = withStepsDone({ descChecks: checks }, date, id, done ? labels : []);
    }
    return { dailyLogs: logs, lateDone: late, habitProgress: progress, doneAt, ...(checks !== routine.descChecks ? { descChecks: checks } : {}) };
}

export const setHabitDone = (routine: Routine, date: string, habitId: string, done: boolean, opts: TickOpts = {}) =>
    setHabitsDone(routine, date, [habitId], done, opts);

/** Weekly habits are ticked like any habit (dailyLogs by date); unticking clears every day it was ticked this week. */
export function toggleGistHabit(routine: Routine, date: string, habit: GistHabit): TickFields {
    if (!habit.done) return setHabitDone(routine, date, habit.id, true);
    return (habit.doneDays.length ? habit.doneDays : [date]).reduce<TickFields>(
        (r, d) => ({...r, ...setHabitDone({...routine, ...r}, d, habit.id, false)}), {dailyLogs: routine.dailyLogs, lateDone: routine.lateDone, habitProgress: routine.habitProgress, doneAt: routine.doneAt});
}

// ---------- journal (section 38): entries append to one note per month; see utils/journal.ts ----------

/** JSON life memos (web app, MCP without a vault): appends the entry to the month memo, creating it. */
export function appendJournalMemo(memos: NoteItem[], date: string, entry: string, at = new Date().toISOString()): NoteItem[] {
    const id = journalMemoId(date);
    const title = journalTitle(date);
    const memo = memos.find(n => n.id === id) || memos.find(n => (n.name ?? n.title) === title);
    if (memo) return memos.map(n => (n === memo ? { ...n, content: appendEntry(n.content || '', entry), updatedAt: at } : n));
    return [...memos, { id, name: title, content: `${JOURNAL_INTRO}\n\n${entry}\n`, folderId: null, createdAt: at, updatedAt: at, isLife: true }];
}

/** Saving a journal entry ticks the routine's journal habit, if one is set. */
export function tickJournalHabit(routine: Routine, date: string): Partial<Routine> {
    const hid = routine.journalHabitId;
    return typeof hid === 'string' && habitsOf(routine).some(h => h.id === hid) ? setHabitDone(routine, date, hid, true) : {};
}

export function toggleMilestoneDone(map: Record<string, string> | undefined, key: string, at = new Date().toISOString()): Record<string, string> {
    const next = { ...(map || {}) };
    if (next[key]) delete next[key];
    else next[key] = at;
    return next;
}

/** "07:15" style label for minutes from midnight. */
export function clock(mins: number): string {
    const h = Math.floor(mins / 60) % 24;
    const ap = h >= 12 ? 'pm' : 'am';
    return `${h % 12 === 0 ? 12 : h % 12}:${String(mins % 60).padStart(2, '0')} ${ap}`;
}

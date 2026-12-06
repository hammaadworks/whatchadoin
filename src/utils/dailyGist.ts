/**
 * Daily Gist (design log D48-D49, section 33): the one end-of-day screen, as data.
 * Pure: no browser or storage imports, so the app, WebMCP and the MCP server all build the same gist.
 * Dates are local 'YYYY-MM-DD' strings; callers pass today from their own local-date helper.
 */
import type { ClosedDay, Habit, QuickTask, Routine } from '../types/routine';
import type { NoteItem } from '../types/schema';
import { getEffectiveHabitBlocks } from '../utils.ts';

export type { ClosedDay };

/** One day's journal: three lines, stored as a block in that month's routine memo (design log section 34). */
export interface JournalEntry {
    did: string;
    win: string;
    lesson: string;
}

export interface GistHabit {
    id: string;
    name: string;
    weekly: boolean;
    /** Minutes from midnight of the habit's first block in the day's template, null when unscheduled. */
    startTime: number | null;
    done: boolean;
    /** Weekly habits: the date this week it was ticked (may be another day). */
    doneOn: string | null;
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
    score: { done: number; total: number };
    habits: GistHabit[];
    carriedOver: GistCarry[];
    tasks: Array<{ id: string; name: string }>;
    milestones: { due: GistMilestone[]; upcoming: GistMilestone[] };
    money: { monthEarned: number; monthTarget: number };
    counterIds: string[];
    journal: JournalEntry | null;
    /** Title of the memo the day's journal lives in ("Journal — December 2026"). */
    journalMemo: string;
    journalHabitId: string | null;
    tomorrow: { date: string; firstBlock: { name: string; startTime: number } | null; special: string[] };
    closed: ClosedDay | null;
}

export interface GistSource {
    routine: Routine;
    tasks?: QuickTask[];
    milestones?: Record<string, string>;
    milestonesDone?: Record<string, string>;
    coins?: { entries?: Array<{ year?: number; month?: number; amount?: unknown }>; targets?: Record<string, number> };
    counters?: Array<{ id: string; cadence?: string }>;
    /** The routine's memos (state.plans.byRoutine[routine.id]); the journal is read from them. */
    memos?: NoteItem[];
}

type DayLogs = Record<string, Record<string, boolean>>;

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_WORD = /\b(sun|mon|tue|wed|thu|fri|sat)(?:days?|nesdays?|urdays?|rsdays?|sdays?)?\b/gi;

// ---------- local dates ----------

export function ymd(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseYmd(s: string): Date {
    const [y = 1970, m = 1, d = 1] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
}

export function addDaysStr(s: string, n: number): string {
    const d = parseYmd(s);
    d.setDate(d.getDate() + n);
    return ymd(d);
}

const weekdayOf = (s: string) => parseYmd(s).getDay();

// ---------- habits ----------

export function habitsOf(routine: Routine | null | undefined): Habit[] {
    const h = routine?.habits;
    if (!h) return [];
    return Array.isArray(h) ? h : [...(h.daily || []), ...(h.weekly || [])];
}

export const isWeeklyHabit = (h: Habit) => h.type === 'weekly' || h.cadence === 'weekly';

/** D49: missed habits carry over until done. Weekly habits and time-bound ones (carryOver: false) never do. */
export const carriesOver = (h: Habit) => h.carryOver !== false && !isWeeklyHabit(h);

const normName = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** The template planned for a weekday (0 = Sunday); the mapping may use day names, short or lowercase names, or 0-6 keys. */
function templateForDay(routine: Routine, dow: number) {
    const templates = routine.templates || [];
    const day = DAY_NAMES[dow]!;
    const m = (routine.dayMapping || {}) as Record<string, string>;
    const id = m[day] || m[day.toLowerCase()] || m[day.slice(0, 3)] || m[day.slice(0, 3).toLowerCase()] || m[String(dow)] || routine.activeTemplateId;
    return templates.find(t => t.id === id) || templates[0] || null;
}

export const templateFor = (routine: Routine, date: string) => templateForDay(routine, weekdayOf(date));

/** A template block stands for a habit when it is linked by id or carries the habit's name. */
const blockIsHabit = (b: { routineGoalId?: string; name: string }, h: Habit) => String(b.routineGoalId) === h.id || normName(b.name) === normName(h.name);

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
    const days = habitDays(h, routine);
    return days.length === 0 || days.includes(weekdayOf(date));
};

const isDone = (logs: DayLogs | undefined, date: string, id: string) => logs?.[date]?.[id] === true;

/** Sunday-start week, like counters. */
function weekDates(date: string): string[] {
    const sunday = addDaysStr(date, -weekdayOf(date));
    return Array.from({ length: 7 }, (_, i) => addDaysStr(sunday, i));
}

/** A habit made in the app has id 'rg-<epoch ms>'; it cannot be missed before it existed. */
function createdOn(h: Habit): string | null {
    const m = /^rg-(\d{13})$/.exec(h.id);
    return m ? ymd(new Date(Number(m[1]))) : null;
}

function carriedOver(routine: Routine, habits: Habit[], date: string): GistCarry[] {
    const start = typeof routine.start === 'string' ? routine.start : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || start >= date) return [];
    const yesterday = addDaysStr(date, -1);
    const last = typeof routine.end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(routine.end) && routine.end < yesterday ? routine.end : yesterday;
    const logs = routine.dailyLogs;
    const late = routine.lateDone || {};
    const out: GistCarry[] = [];
    for (const h of habits.filter(carriesOver)) {
        const made = createdOn(h);
        const from = made && made > start ? made : start;
        const dates: string[] = [];
        const lateToday: string[] = [];
        for (let d = last; d >= from; d = addDaysStr(d, -1)) {
            if (!dueOn(h, routine, d)) continue;
            const at = late[d]?.[h.id];
            if (at && ymd(new Date(at)) === date) lateToday.push(d);
            else if (!isDone(logs, d, h.id)) dates.push(d);
        }
        if (dates.length || lateToday.length) out.push({ habitId: h.id, name: h.name, dates, lateToday });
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
    const horizon = addDaysStr(date, 7);
    const due: GistMilestone[] = [];
    const upcoming: GistMilestone[] = [];
    for (const d of Object.keys(src.milestones || {}).sort()) {
        if (d > horizon) continue;
        for (const block of String(src.milestones![d] || '').split('\n\n')) {
            if (!block.trim()) continue;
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

export function gistCounterIds(routine: Routine, counters: GistSource['counters'] = []): string[] {
    const pinned = Array.isArray(routine.gistCounterIds) ? routine.gistCounterIds.filter(id => counters.some(c => c.id === id)) : [];
    return pinned.length ? pinned : counters.filter(c => c.cadence === 'daily').map(c => c.id);
}

export function buildDailyGist(src: GistSource, date: string): DailyGist {
    const routine = src.routine;
    const all = habitsOf(routine);
    const logs = routine.dailyLogs;
    const week = weekDates(date);

    const blocks = getEffectiveHabitBlocks(templateFor(routine, date)?.blocks || []);
    const startOf = (h: Habit): number | null => {
        const times = blocks.filter(b => blockIsHabit(b, h)).map(b => b.startTime);
        return times.length ? Math.min(...times) : null;
    };

    const habits: GistHabit[] = all
        .filter(h => dueOn(h, routine, date))
        .map(h => {
            const weekly = isWeeklyHabit(h);
            const doneOn = weekly ? (week.find(d => isDone(logs, d, h.id)) ?? null) : (isDone(logs, date, h.id) ? date : null);
            return { id: h.id, name: h.name, weekly, startTime: startOf(h), done: !!doneOn, doneOn, days: habitDays(h, routine) };
        })
        .map((h, i) => ({ h, i }))
        .sort((a, b) => (a.h.startTime ?? Infinity) - (b.h.startTime ?? Infinity) || a.i - b.i)
        .map(({ h }) => h);

    const tomorrow = addDaysStr(date, 1);
    const tBlocks = getEffectiveHabitBlocks(templateFor(routine, tomorrow)?.blocks || []).sort((a, b) => a.startTime - b.startTime);
    const special = all.filter(h => {
        const days = habitDays(h, routine);
        return days.length > 0 && days.includes(weekdayOf(tomorrow));
    }).map(h => h.name);

    const [y, m] = date.split('-').map(Number);
    const monthEarned = (src.coins?.entries || [])
        .filter(e => e.year === y && e.month === m)
        .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

    const journalHabitId = typeof routine.journalHabitId === 'string' && all.some(h => h.id === routine.journalHabitId) ? routine.journalHabitId : null;
    const journal = readJournal(src.memos || [], routine, date);
    const closed = (routine.closedDays || {})[date] || null;

    return {
        date,
        routineId: routine.id,
        routineName: routine.name,
        score: { done: habits.filter(h => h.done).length, total: habits.length },
        habits,
        carriedOver: carriedOver(routine, all, date),
        tasks: (src.tasks || []).filter(t => !t.completed).map(t => ({ id: t.id, name: String(t.name ?? (t as { text?: string }).text ?? '') })),
        milestones: milestonesFor(src, date),
        money: { monthEarned, monthTarget: Number(src.coins?.targets?.[String(y)] || 0) },
        counterIds: gistCounterIds(routine, src.counters),
        journal,
        journalMemo: journalMemoTitle(date),
        journalHabitId,
        tomorrow: { date: tomorrow, firstBlock: tBlocks[0] ? { name: tBlocks[0].name, startTime: tBlocks[0].startTime } : null, special },
        closed
    };
}

// ---------- writes (pure: return the routine fields to save) ----------

/**
 * Ticks or unticks a habit on a date in the same dailyLogs the Habits pane uses.
 * `late` marks a past date done late: stored in lateDone[date][habitId] (when) and counted as done in dailyLogs.
 */
export function setHabitDone(routine: Routine, date: string, habitId: string, done: boolean, opts: { late?: boolean; at?: string } = {}): Pick<Routine, 'dailyLogs' | 'lateDone'> {
    const logs = { ...((routine.dailyLogs || {}) as DayLogs) };
    logs[date] = { ...(logs[date] || {}), [habitId]: done };
    const late = { ...(routine.lateDone || {}) };
    if (done && opts.late) {
        late[date] = { ...(late[date] || {}), [habitId]: opts.at || new Date().toISOString() };
    } else if (late[date]?.[habitId]) {
        const { [habitId]: _gone, ...rest } = late[date]!;
        if (Object.keys(rest).length) late[date] = rest;
        else delete late[date];
    }
    return { dailyLogs: logs, lateDone: late };
}

/** Weekly habits are ticked like any habit (dailyLogs by date); unticking clears the day it was done this week. */
export function toggleGistHabit(routine: Routine, date: string, habit: GistHabit): Pick<Routine, 'dailyLogs' | 'lateDone'> {
    return habit.done ? setHabitDone(routine, habit.doneOn || date, habit.id, false) : setHabitDone(routine, date, habit.id, true);
}

// ---------- journal: one routine memo per month ----------

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const FIELDS = [['did', 'Did'], ['win', 'Win'], ['lesson', 'Lesson']] as const;
const DAY_HEADING = /^### [A-Z][a-z]{2} (\d{1,2}) [A-Z][a-z]{2}\s*$/;

export const journalMemoTitle = (date: string) => `Journal — ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
/** Fixed id per month, so two devices creating the same month's memo merge into one (memos union by id). */
const journalMemoId = (date: string) => `journal-${date.slice(0, 7)}`;
const memoName = (n: NoteItem) => n.name ?? n.title ?? '';
const findJournalMemo = (memos: NoteItem[], date: string) =>
    memos.find(n => n.id === journalMemoId(date)) || memos.find(n => memoName(n) === journalMemoTitle(date));

/** "### Mon 7 Dec" */
function dayHeading(date: string): string {
    return `### ${DAY_NAMES[weekdayOf(date)]!.slice(0, 3)} ${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]!.slice(0, 3)}`;
}

/** Splits a journal memo into the text before the first day and one block per day of the month. */
function splitDays(content: string): { head: string; days: Map<number, string> } {
    const days = new Map<number, string>();
    const head: string[] = [];
    let day: number | null = null;
    let block: string[] = [];
    const flush = () => { if (day !== null) days.set(day, block.join('\n').trimEnd()); };
    for (const line of content.split('\n')) {
        const m = DAY_HEADING.exec(line);
        if (m) {
            flush();
            day = Number(m[1]);
            block = [line];
        } else if (day === null) head.push(line);
        else block.push(line);
    }
    flush();
    return { head: head.join('\n').trim(), days };
}

function formatDay(date: string, e: JournalEntry): string {
    // Extra lines of a field stay inside its bullet (2-space continuation), so they read back as one field.
    const line = (label: string, v: string) => `- ${label}: ${v.trim().split('\n').map(s => s.trimEnd()).join('\n  ')}`.trimEnd();
    return [dayHeading(date), ...FIELDS.map(([k, label]) => line(label, e[k]))].join('\n');
}

function parseDay(block: string): JournalEntry {
    const out: JournalEntry = { did: '', win: '', lesson: '' };
    let key: keyof JournalEntry | null = null;
    for (const line of block.split('\n').slice(1)) {
        const m = /^- (Did|Win|Lesson):\s?(.*)$/.exec(line);
        if (m) {
            key = FIELDS.find(f => f[1] === m[1])![0];
            out[key] = m[2]!.trim();
        } else if (key && line.startsWith('  ')) out[key] += `\n${line.slice(2)}`;
    }
    return out;
}

/** Before section 34 the journal lived in routine.journal[date]; those entries move into the month memos. */
type LegacyJournal = Record<string, Partial<JournalEntry>>;
const legacyJournal = (routine: Routine): LegacyJournal =>
    routine.journal && typeof routine.journal === 'object' ? routine.journal as LegacyJournal : {};

/** The journal for a date, read back from its month memo (or an entry not yet migrated). */
export function readJournal(memos: NoteItem[], routine: Routine, date: string): JournalEntry | null {
    const memo = findJournalMemo(memos, date);
    const block = memo && splitDays(memo.content || '').days.get(Number(date.slice(8, 10)));
    if (block) return parseDay(block);
    const old = legacyJournal(routine)[date];
    return old ? { did: old.did || '', win: old.win || '', lesson: old.lesson || '' } : null;
}

/** Writes one day's block into its month memo (created if missing); same date again replaces it; days stay in order. */
function upsertDay(memos: NoteItem[], date: string, entry: JournalEntry, at: string, keepExisting = false): NoteItem[] {
    const memo = findJournalMemo(memos, date);
    const { head, days } = splitDays(memo?.content || '');
    const day = Number(date.slice(8, 10));
    if (keepExisting && days.has(day)) return memos;
    days.set(day, formatDay(date, entry));
    const content = [head, ...[...days.keys()].sort((a, b) => a - b).map(d => days.get(d)!)].filter(Boolean).join('\n\n') + '\n';
    if (memo) return memos.map(n => (n === memo ? { ...n, content, updatedAt: at } : n));
    return [...memos, { id: journalMemoId(date), name: journalMemoTitle(date), content, folderId: null, createdAt: at, updatedAt: at, isLife: false }];
}

/** Moves any routine.journal entries into the month memos (a memo's own block wins). Null when there is nothing to move. */
export function migrateJournal(routine: Routine, memos: NoteItem[], at = new Date().toISOString()): { routine: Partial<Routine>; memos: NoteItem[] } | null {
    if (routine.journal === undefined) return null;
    let next = memos;
    for (const [date, e] of Object.entries(legacyJournal(routine)).sort()) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const entry = { did: e.did || '', win: e.win || '', lesson: e.lesson || '' };
        if (entry.did.trim() || entry.win.trim() || entry.lesson.trim()) next = upsertDay(next, date, entry, at, true);
    }
    return { routine: { journal: undefined }, memos: next };
}

/**
 * Appends (or replaces) the day's three lines in that month's routine memo "Journal — <Month> <YYYY>" and ticks the
 * routine's journal habit (if one is set). Returns the routine fields and the routine's new memo list to save.
 */
export function saveJournal(routine: Routine, memos: NoteItem[], date: string, entry: JournalEntry, at = new Date().toISOString()): { routine: Partial<Routine>; memos: NoteItem[] } {
    const clean = { did: entry.did.trim(), win: entry.win.trim(), lesson: entry.lesson.trim() };
    const migrated = migrateJournal(routine, memos, at);
    const out: Partial<Routine> = { ...migrated?.routine };
    const next = upsertDay(migrated?.memos || memos, date, clean, at);
    const hid = routine.journalHabitId;
    if (typeof hid === 'string' && habitsOf(routine).some(h => h.id === hid) && (clean.did || clean.win || clean.lesson)) {
        Object.assign(out, setHabitDone(routine, date, hid, true));
    }
    return { routine: out, memos: next };
}

export function closeDay(routine: Routine, date: string, score: { done: number; total: number }, at = new Date().toISOString()): Pick<Routine, 'closedDays'> {
    return { closedDays: { ...(routine.closedDays || {}), [date]: { at, done: score.done, total: score.total } } };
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

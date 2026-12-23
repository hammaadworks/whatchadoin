/**
 * Journal tools, written once (audit Phase 3.3 + Phase 4): which months to read, what an AI gets back, adding an entry,
 * and the Daily Gist. Reading and writing a month note is platform work, so it goes through a JournalStore.
 */
import type { WhatchadoinState } from '../types/schema.ts';
import { beatStatus, carriesOver, getTargetForDate, measureOf, winRule } from '../utils/counterModel.ts';
import { rolloverScoped } from '../utils/counterScope.ts';
import { appendJournalMemo, buildDailyGist, habitsOf } from '../utils/dailyGist.ts';
import { tickHabits } from './habits.ts';
import { dayEntries, entriesOn, journalMemoId, journalText, journalTitle, monthsBetween, parseDayJournal, parseJournal, type JournalText, type Mentionable, type ParsedEntry } from '../utils/journal.ts';
import { todayYmd } from '../utils/localDate.ts';
import { activeRoutine, type ToolCtx, type ToolOut } from './common.ts';

/** The months a read_journal call asks for: `from`/`to` (YYYY-MM), or one `month`, default this month. */
export function journalMonths(i: Record<string, any> = {}, today = todayYmd()): string[] {
    const month = i.month ?? today.slice(0, 7);
    if (!i.from && !i.to) {
        if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('month must be YYYY-MM.');
        return [month];
    }
    return monthsBetween(i.from ?? i.to, i.to ?? today.slice(0, 7));
}

/** Everything an entry can @-mention: habits of every routine (the journal is shared) and all goals. */
export function journalMentionables(s: WhatchadoinState): Mentionable[] {
    const seen = new Set<string>();
    const out: Mentionable[] = [];
    const add = (x: { id?: unknown; name?: unknown }, kind: Mentionable['kind']) => {
        const id = String(x?.id ?? ''), name = String(x?.name ?? '').trim();
        if (id && name && !seen.has(`${kind}:${id}`)) { seen.add(`${kind}:${id}`); out.push({ id, name, kind }); }
    };
    const active = s.routines.find((r) => r.id === s.activeRoutineId);
    for (const r of [active, ...s.routines].filter(Boolean)) habitsOf(r!).forEach((h) => add(h, 'habit'));
    for (const g of [...s.goals.life, ...s.goals.money, ...s.routines.flatMap((r) => r.routineGoals ?? [])]) add(g, 'goal');
    return out;
}

export interface MonthText { month: string; note: string; text: string }
/** A daily note's journal section (D135): its date, the note's path, and the section's text only. */
export interface DayText { date: string; note: string; text: string }

const byWhen = (a: ParsedEntry, b: ParsedEntry) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time);

/**
 * read_journal's answer: parsed entries across the months, from the month notes AND the daily notes' whatchadoin
 * sections, merged by date and time (switching "Journal goes to" loses nothing, D135). The raw month text comes too
 * when one month was asked, as before.
 */
export function journalReadResult(s: WhatchadoinState, months: MonthText[], days: DayText[] = [], notice?: string) {
    const known = journalMentionables(s);
    const entries = [...months.flatMap((m) => parseJournal(m.text, m.month, known)), ...days.flatMap((d) => parseDayJournal(d.text, d.date, known))]
        .map((e, i) => ({ e, i })).sort((a, b) => byWhen(a.e, b.e) || a.i - b.i).map(({ e }) => e);
    const one = months.length === 1 ? months[0]! : null;
    return {
        from: months[0]?.month, to: months.at(-1)?.month,
        notes: [...months.map(({ month, note }) => ({ month, note })), ...days.map(({ date, note }) => ({ date, note }))],
        entries,
        ...(one ? { note: one.note, text: one.text } : {}),
        ...(notice ? { notice } : {}),
        ...(entries.length ? {} : { message: notice
            ? `No journal entries could be read from ${months[0]?.month} to ${months.at(-1)?.month}. ${notice}`
            : `No journal entries from ${months[0]?.month} to ${months.at(-1)?.month}. That means nothing was written, not that nothing happened.` })
    };
}

// ---------------------------------------------------------------------------
// The journal tools themselves (Phase 4): written once against a JournalStore; each runner picks the store
// (the vault's month note through the plugin or on disk, else the JSON month memo, design log section 38).
// ---------------------------------------------------------------------------

/**
 * Where the journal lives. `note` names it for the user (a vault path, or the memo's title). The store picks the
 * month note or the day's note by the "Journal goes to" setting (D135), so it gets the entry in both forms.
 */
export interface JournalStore {
    /** The month note (YYYY-MM). */
    read(month: string): Promise<{ note: string; text: string }>;
    /**
     * Daily notes from `from` to `to` (YYYY-MM-DD) that hold a whatchadoin section. Absent = no daily notes (web).
     * `notice`: why some days could not be read (said to the user, never a silent "nothing was written").
     */
    readDays?(from: string, to: string): Promise<{ days: DayText[]; notice?: string }>;
    /** `notice`: said to the user when the entry could not go where the setting says (e.g. an unsupported date format). */
    append(date: string, entry: JournalText, at: Date): Promise<{ note: string; notice?: string }>;
}

/** The last day of a YYYY-MM month. */
const monthEnd = (month: string) => {
    const [y, m] = month.split('-').map(Number) as [number, number];
    return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
};

/** The web app's journal: one JSON life memo per month. */
export function jsonJournalStore(get: () => WhatchadoinState, set: (s: WhatchadoinState) => void): JournalStore {
    return {
        async read(month) {
            const date = `${month}-01`;
            const memo = get().plans.lifePlans.find((m) => m.id === journalMemoId(date));
            return { note: journalTitle(date), text: memo?.content || '' };
        },
        async append(date, entry, at) {
            const s = get();
            set({ ...s, plans: { ...s.plans, lifePlans: appendJournalMemo(s.plans.lifePlans, date, entry.month, at.toISOString()) } });
            return { note: journalTitle(date) };
        }
    };
}

/** What an async tool gets: its store and the state as it is now (read after any write the store made). */
export interface JournalEnv { store: JournalStore; get: () => WhatchadoinState }
export type JournalTool = (env: JournalEnv, inputs: Record<string, any>, ctx?: ToolCtx) => Promise<ToolOut>;

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const dateOf = (i: Record<string, any>, ctx: ToolCtx) => {
    const date = i.date || ctx.today || todayYmd();
    if (!YMD.test(date)) throw new Error('date must be YYYY-MM-DD.');
    return date;
};

const tools = {
    read_journal: async ({ store, get }, i = {}, ctx = {}) => {
        const list = journalMonths(i, ctx.today ?? todayYmd());
        const months = await Promise.all(list.map(async (month) => ({ month, ...(await store.read(month)) })));
        const { days, notice } = store.readDays ? await store.readDays(`${list[0]}-01`, monthEnd(list.at(-1)!)) : { days: [], notice: undefined };
        return { result: journalReadResult(get(), months, days, notice) };
    },

    /** Appends the text to the journal (the day's note or the month note, D135) and ticks the routine's journal habit. */
    add_journal_entry: async ({ store, get }, i = {}, ctx = {}) => {
        const date = dateOf(i, ctx);
        const text = typeof i.text === 'string' ? i.text : '';
        if (!text.trim()) throw new Error('text is required.');
        const at = ctx.now ?? new Date();
        const { note, notice } = await store.append(date, journalText(date, text, at, activeRoutine(get()).name), at);
        const s = get();
        // the one tick rule (steps and their counter links follow); an already done habit stays as it is
        const hid = activeRoutine(s).journalHabitId;
        const state = typeof hid === 'string' && habitsOf(activeRoutine(s)).some((h) => h.id === hid) ? tickHabits(s, date, [hid], true, {}, ctx) : s;
        return { state, result: { success: true, date, note, ...(notice ? { notice } : {}), message: `Journal entry added to ${note}.${notice ? ` ${notice}` : ''}` } };
    },

    /** The day as the Daily Gist shows it (D48): habits, tasks, milestones, money, counters and today's journal. */
    read_daily_gist: async ({ store, get }, i = {}, ctx = {}) => {
        const date = dateOf(i, ctx);
        const today = ctx.today ?? todayYmd();
        const s = get();
        const gist = buildDailyGist({ routine: activeRoutine(s), tasks: s.tasks.quick, milestones: s.milestones, milestonesDone: s.milestonesDone, coins: s.coins, counters: s.counters, routines: s.routines }, date);
        const counters = gist.counterIds.flatMap((id) => {
            const c0 = s.counters.find((x) => x.id === id);
            if (!c0) return [];
            const c = date === today ? rolloverScoped(c0, today, s.routines) : c0;
            // a beat counter has no target or carry-over: its bar is the last period
            const aim = winRule(c) === 'beat' ? { goal: 'beat last', bar: beatStatus(c).bar } : { target: getTargetForDate(c, date), carried: carriesOver(c) ? c.backlog || 0 : 0 };
            return [{ id: c.id, name: c.name, cadence: c.cadence, measure: measureOf(c), unit: c.unit, today: c.todayCount || 0, ...aim, quickSteps: c.quickSteps || [1, 5, 10] }];
        });
        const month = await store.read(date.slice(0, 7));
        const read = await store.readDays?.(date, date);
        const day = read?.days[0];
        const { counterIds: _ids, ...rest } = gist;
        // today's entries from both places, month note first (switching modes mid-day keeps both)
        const entries = [...entriesOn(month.text, date), ...(day ? dayEntries(day.text) : [])];
        return { result: { ...rest, counters, journal: { note: day?.note ?? month.note, today: entries, ...(read?.notice ? { notice: read.notice } : {}) } } };
    }
} satisfies Record<string, JournalTool>;

export type JournalToolName = keyof typeof tools;
export const journalTools: Record<JournalToolName, JournalTool> = tools;
export const isJournalTool = (name: string): name is JournalToolName => Object.hasOwn(journalTools, name);

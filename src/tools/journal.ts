/**
 * Journal tools, written once (audit Phase 3.3 + Phase 4): which months to read, what an AI gets back, adding an entry,
 * and the Daily Gist. Reading and writing a month note is platform work, so it goes through a JournalStore.
 */
import type { WhatchadoinState } from '../types/schema.ts';
import { beatStatus, carriesOver, getTargetForDate, measureOf, winRule } from '../utils/counterModel.ts';
import { rolloverScoped } from '../utils/counterScope.ts';
import { appendJournalMemo, buildDailyGist, doneTimeOf, habitsOf } from '../utils/dailyGist.ts';
import { tickHabits } from './habits.ts';
import { dayEntries, entriesOn, journalMemoId, journalText, journalTitle, monthsBetween, parseDayJournal, parseJournal, type JournalText, type Mentionable, type ParsedEntry } from '../utils/journal.ts';
import { todayYmd } from '../utils/localDate.ts';
import type { DayText, JournalRead, MonthText } from '../utils/journalNotes.ts';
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

export type { DayText, JournalRead, MonthText } from '../utils/journalNotes.ts';

const byWhen = (a: ParsedEntry, b: ParsedEntry) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time);

const entryKey = (e: ParsedEntry) => JSON.stringify([e.date, e.time, e.routine, e.text, e.missed]);

/**
 * Entries from several notes, merged: an entry that two notes both hold (a copy, or one note read under two names)
 * is kept once, but entries a note itself holds are all kept, even two identical ones written in the same minute
 * ("Alhamdulillah" twice). Per key, as many as the note holding it most often. Order is the input order.
 */
export function mergeAcrossNotes<T>(perNote: T[][], key: (t: T) => string): T[] {
    const most = new Map<string, number>();
    for (const list of perNote) {
        const n = new Map<string, number>();
        for (const t of list) n.set(key(t), (n.get(key(t)) ?? 0) + 1);
        for (const [k, c] of n) most.set(k, Math.max(most.get(k) ?? 0, c));
    }
    const kept = new Map<string, number>();
    return perNote.flat().filter((t) => {
        const k = key(t), c = kept.get(k) ?? 0;
        if (c >= (most.get(k) ?? 0)) return false;
        kept.set(k, c + 1);
        return true;
    });
}

/**
 * read_journal's answer: parsed entries across the months, from every note that holds them (month notes under any
 * name they had, day notes, the daily notes' whatchadoin sections: D135, D145), merged by date and time without
 * repeats, so switching "Journal goes to" or a name format loses nothing. When one month was asked, `note` names where
 * its entries go and `text` holds its month notes' raw text, as before.
 */
export function journalReadResult(s: WhatchadoinState, read: JournalRead, monthsAsked: string[], target?: string) {
    const known = journalMentionables(s);
    const { months, days, notice } = read;
    const perNote = [...months.map((m) => parseJournal(m.text, m.month, known)), ...days.map((d) => parseDayJournal(d.text, d.date, known))];
    const entries = mergeAcrossNotes(perNote, entryKey)
        .map((e, i) => ({ e, i })).sort((a, b) => byWhen(a.e, b.e) || a.i - b.i).map(({ e }) => e);
    const from = monthsAsked[0], to = monthsAsked.at(-1);
    const one = monthsAsked.length === 1;
    return {
        from, to,
        notes: [...months.map(({ month, note }) => ({ month, note })), ...days.map(({ date, note }) => ({ date, note }))],
        entries,
        ...(one ? { note: target ?? months[0]?.note, text: months.map((m) => m.text).join('\n\n') } : {}),
        ...(notice ? { notice } : {}),
        ...(entries.length ? {} : { message: notice
            ? `No journal entries could be read from ${from} to ${to}. ${notice}`
            : `No journal entries from ${from} to ${to}. That means nothing was written, not that nothing happened.` })
    };
}

// ---------------------------------------------------------------------------
// The journal tools themselves (Phase 4): written once against a JournalStore; each runner picks the store
// (the vault's month note through the plugin or on disk, else the JSON month memo, design log section 38).
// ---------------------------------------------------------------------------

/**
 * Where the journal lives. `note` names it for the user (a vault path, or the memo's title). The store picks where an
 * entry goes by "Journal goes to" (D135, D145), so it gets the entry in both forms (month note, day note).
 */
export interface JournalStore {
    /**
     * Every note with entries from `from` to `to` (YYYY-MM-DD), wherever they were written. `notice`: why some could
     * not be read (said to the user, never a silent "nothing was written").
     */
    read(from: string, to: string): Promise<JournalRead>;
    /** Where an entry for `date` goes now (a vault path, or the memo's title). */
    target(date: string): Promise<string>;
    /** `notice`: said to the user when the entry could not go where the setting says (e.g. an unsupported name format). */
    append(date: string, entry: JournalText, at: Date): Promise<{ note: string; notice?: string }>;
}

/** The last day of a YYYY-MM month. */
const monthEnd = (month: string) => {
    const [y, m] = month.split('-').map(Number) as [number, number];
    return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
};

/** The web app's journal: one JSON life memo per month (no vault, so no day notes). */
export function jsonJournalStore(get: () => WhatchadoinState, set: (s: WhatchadoinState) => void): JournalStore {
    return {
        async read(from, to) {
            const lifePlans = get().plans.lifePlans;
            const months: MonthText[] = monthsBetween(from.slice(0, 7), to.slice(0, 7)).flatMap((month) => {
                const memo = lifePlans.find((m) => m.id === journalMemoId(`${month}-01`));
                return memo ? [{ month, note: journalTitle(`${month}-01`), text: memo.content || '' }] : [];
            });
            return { months, days: [] as DayText[] };
        },
        target: async (date) => journalTitle(date),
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
        const read = await store.read(`${list[0]}-01`, monthEnd(list.at(-1)!));
        const target = list.length === 1 ? await store.target(`${list[0]}-01`) : undefined;
        return { result: journalReadResult(get(), read, list, target) };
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
        const read = await store.read(date, date);
        const { counterIds: _ids, ...rest } = gist;
        // today's entries from every note that holds them (month notes first, then day notes), each once
        const entries = mergeAcrossNotes([...read.months.map((m) => entriesOn(m.text, date)), ...read.days.map((d) => dayEntries(d.text))], (e) => e);
        const note = await store.target(date);
        // when each habit was ticked (D150): the real order of the day; a weekly habit's time is from the day it was ticked
        const habits = rest.habits.map((h) => { const at = doneTimeOf(activeRoutine(s), h.doneOn || date, h.id); return h.done && at ? { ...h, doneAt: at } : h; });
        return { result: { ...rest, habits, counters, journal: { note, today: entries, ...(read.notice ? { notice: read.notice } : {}) } } };
    }
} satisfies Record<string, JournalTool>;

export type JournalToolName = keyof typeof tools;
export const journalTools: Record<JournalToolName, JournalTool> = tools;
export const isJournalTool = (name: string): name is JournalToolName => Object.hasOwn(journalTools, name);

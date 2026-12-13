/**
 * Journal tools, written once (audit Phase 3.3 + Phase 4): which months to read, what an AI gets back, adding an entry,
 * and the Daily Gist. Reading and writing a month note is platform work, so it goes through a JournalStore.
 */
import type { WhatchadoinState } from '../types/schema.ts';
import { beatStatus, carriesOver, getTargetForDate, measureOf, winRule } from '../utils/counterModel.ts';
import { rolloverScoped } from '../utils/counterScope.ts';
import { appendJournalMemo, buildDailyGist, habitsOf } from '../utils/dailyGist.ts';
import { tickHabits } from './habits.ts';
import { dispatchDataOf, getResolvedPlatformSlots } from '../utils/dispatchModel.ts';
import { entriesOn, journalEntry, journalMemoId, journalTitle, monthsBetween, parseJournal, type Mentionable } from '../utils/journal.ts';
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

/** read_journal's answer: parsed entries across the months (plus the raw text when one month was asked, as before). */
export function journalReadResult(s: WhatchadoinState, months: MonthText[]) {
    const known = journalMentionables(s);
    const entries = months.flatMap((m) => parseJournal(m.text, m.month, known));
    const one = months.length === 1 ? months[0]! : null;
    return {
        from: months[0]?.month, to: months.at(-1)?.month,
        notes: months.map(({ month, note }) => ({ month, note })),
        entries,
        ...(one ? { note: one.note, text: one.text } : {}),
        ...(entries.length ? {} : { message: `No journal entries from ${months[0]?.month} to ${months.at(-1)?.month}. That means nothing was written, not that nothing happened.` })
    };
}

// ---------------------------------------------------------------------------
// The journal tools themselves (Phase 4): written once against a JournalStore; each runner picks the store
// (the vault's month note through the plugin or on disk, else the JSON month memo, design log section 38).
// ---------------------------------------------------------------------------

/** Where the month notes live. `note` names it for the user (a vault path, or the memo's title). */
export interface JournalStore {
    read(month: string): Promise<{ note: string; text: string }>;
    append(date: string, entry: string, at: Date): Promise<{ note: string }>;
}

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
            set({ ...s, plans: { ...s.plans, lifePlans: appendJournalMemo(s.plans.lifePlans, date, entry, at.toISOString()) } });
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
        const months = await Promise.all(journalMonths(i, ctx.today ?? todayYmd()).map(async (month) => ({ month, ...(await store.read(month)) })));
        return { result: journalReadResult(get(), months) };
    },

    /** Appends the text to the month note (shared by every routine) and ticks the routine's journal habit. */
    add_journal_entry: async ({ store, get }, i = {}, ctx = {}) => {
        const date = dateOf(i, ctx);
        const text = typeof i.text === 'string' ? i.text : '';
        if (!text.trim()) throw new Error('text is required.');
        const at = ctx.now ?? new Date();
        const { note } = await store.append(date, journalEntry(date, text, at, activeRoutine(get()).name), at);
        const s = get();
        // the one tick rule (steps and their counter links follow); an already done habit stays as it is
        const hid = activeRoutine(s).journalHabitId;
        const state = typeof hid === 'string' && habitsOf(activeRoutine(s)).some((h) => h.id === hid) ? tickHabits(s, date, [hid], true, {}, ctx) : s;
        return { state, result: { success: true, date, note, message: `Journal entry added to ${note}.` } };
    },

    /** The day as the Daily Gist shows it (D48): habits, tasks, milestones, money, counters, dispatch and today's journal. */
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
        const dispatch = dispatchDataOf(s.contentDispatch);
        const slots = dispatch.personas.flatMap((p) => (p.platforms || []).flatMap((pl) => getResolvedPlatformSlots(dispatch, date, pl)
            .map((x) => ({ id: x.id, title: x.title, platform: pl.label || pl.id, completed: x.completed }))));
        const { note, text } = await store.read(date.slice(0, 7));
        const { counterIds: _ids, ...rest } = gist;
        return { result: { ...rest, counters, dispatch: slots, journal: { note, today: entriesOn(text, date) } } };
    }
} satisfies Record<string, JournalTool>;

export type JournalToolName = keyof typeof tools;
export const journalTools: Record<JournalToolName, JournalTool> = tools;
export const isJournalTool = (name: string): name is JournalToolName => Object.hasOwn(journalTools, name);

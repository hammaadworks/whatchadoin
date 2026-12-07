/**
 * Timelog tools, written once (audit Phase 4 pattern): pure `(state, inputs, ctx) => {state?, result}`. The MCP server
 * and the in-app assistant/WebMCP both call these, so they cannot drift. Errors are thrown with a plain message.
 */
import type { WhatchadoinState } from '../types/schema.ts';
import { habitsOf, setHabitDone } from '../utils/dailyGist.ts';
import { findByNameOrId } from '../utils/lookup.ts';
import { addDays, todayYmd } from '../utils/localDate.ts';
import { parseDuration } from '../utils.ts';
import { addTimeEntry, deleteTimeEntry, editTimeEntry, rangeEndingAt, summarizeTime, type TimeEntry, type TimeEntryInput, type TimeResult } from '../utils/timeLog.ts';

export interface ToolCtx { today?: string; newId?: () => string; now?: Date }
export interface ToolOut { state?: WhatchadoinState; result: unknown }

const activeOf = (s: WhatchadoinState) => s.routines.find((r) => r.id === s.activeRoutineId) ?? s.routines[0];

/** Habit by id or name (active routine), or a clear error. */
function habitRef(s: WhatchadoinState, ref: unknown) {
    const h = findByNameOrId(habitsOf(activeOf(s)), ref, ref);
    if (!h) throw new Error(`No habit "${String(ref)}" in the active routine.`);
    return h;
}

function goalRef(s: WhatchadoinState, ref: unknown) {
    const all = [...s.goals.life, ...s.goals.money, ...(activeOf(s)?.routineGoals ?? [])] as Array<{ id: string; name?: string }>;
    const g = findByNameOrId(all, ref, ref);
    if (!g) throw new Error(`No goal "${String(ref)}".`);
    return g;
}

/** Tool inputs → entry fields. Accepts the old names (startTime, endTime, desc, tagGoalId) so old prompts keep working. */
function entryInput(s: WhatchadoinState, i: Record<string, any>): TimeEntryInput {
    const out: Record<string, unknown> = {};
    const pick = (k: string, ...alts: string[]) => { for (const a of [k, ...alts]) if (i[a] !== undefined) { out[k] = i[a]; return; } };
    pick('date'); pick('start', 'startTime'); pick('end', 'endTime'); pick('overnight'); pick('note', 'desc');
    pick('client'); pick('project'); pick('billable'); pick('rate'); pick('isPublic'); pick('counterId');
    // '' clears a link (the entry becomes free text); a name or id is looked up
    const habit = i.habitId ?? i.habit;
    if (habit === '') out.habitId = ''; else if (habit) out.habitId = habitRef(s, habit).id;
    const goal = i.goalId ?? i.goal;
    if (goal === '') out.goalId = ''; else if (goal) out.goalId = goalRef(s, goal).id;
    if (i.tagGoalId && !habit && !goal) { // old field: a habit or a goal
        const h = findByNameOrId(habitsOf(activeOf(s)), i.tagGoalId, i.tagGoalId);
        if (h) out.habitId = h.id; else out.goalId = goalRef(s, i.tagGoalId).id;
    }
    return out as TimeEntryInput;
}

function commit(s: WhatchadoinState, r: TimeResult): WhatchadoinState {
    if (r.error) throw new Error(r.error);
    return { ...s, timeLogs: r.list! };
}

const describe = (e: TimeEntry) => `${e.date} ${e.start}–${e.end}${e.overnight ? ' (+1 day)' : ''}${e.note ? `, ${e.note}` : ''}`;

const plannedOf = (s: WhatchadoinState, habitId: string) => {
    const h = habitsOf(activeOf(s)).find((x) => x.id === habitId) as { time?: string; duration?: number } | undefined;
    return h ? parseDuration(h.time ?? h.duration) : 0;
};

/** "planned 30m · actual avg 38m (last 2 weeks)": quiet (enoughData false) until 3 timed sessions. */
export function habitPlannedVsActual(s: WhatchadoinState, habitId: string, today = todayYmd()) {
    const planned = plannedOf(s, habitId);
    const recent = summarizeTime(s.timeLogs, { from: addDays(today, -13), to: today, habitId }).entries;
    const avg = recent.length ? Math.round(recent.reduce((t, e) => t + e.minutes, 0) / recent.length) : null;
    const enoughData = recent.length >= 3;
    const offBy = enoughData && planned > 0 && Math.abs(avg! - planned) / planned > 0.2;
    return { plannedMinutes: planned, sessions: recent.length, actualAvgMinutes: avg, enoughData, offBy };
}

/**
 * Offer "How long?" after a tick (UX rule 1)? Only for today (a range ending now on a past day would be invented),
 * not for habits of 5 min or less, not when the setting is off, not when a linked entry already exists that day.
 */
export function shouldAskHowLong(s: WhatchadoinState, habitId: string, date: string, today = todayYmd()): boolean {
    if (s.settings.askHowLong === false || date !== today || s.timer?.habitId === habitId) return false;
    const planned = plannedOf(s, habitId);
    if (planned > 0 && planned <= 5) return false;
    return !s.timeLogs.some((e) => e.habitId === habitId && e.date === date);
}

export const timelogTools: Record<string, (s: WhatchadoinState, inputs: Record<string, any>, ctx?: ToolCtx) => ToolOut> = {
    read_timelogs(s, i = {}, ctx = {}) {
        const today = ctx.today ?? todayYmd();
        const from = i.from ?? i.date ?? addDays(today, -29);
        const to = i.to ?? i.date ?? today;
        const habitId = i.habit || i.habitId ? habitRef(s, i.habitId ?? i.habit).id : undefined;
        const summary = summarizeTime(s.timeLogs, { from, to, client: i.client, billable: i.billable, habitId });
        return { result: { ...summary, currency: s.settings.currency, ...(habitId ? { habit: habitPlannedVsActual(s, habitId, today) } : {}) } };
    },
    add_timelog(s, i, ctx = {}) {
        const r = addTimeEntry(s.timeLogs, entryInput(s, i), { today: ctx.today, newId: ctx.newId, counters: s.counters });
        if (r.deduped) return { result: { success: true, deduped: true, entry: r.entry, message: `${describe(r.entry!)} is already logged; nothing added.` } };
        const state = commit(s, r);
        return { state, result: { success: true, entry: r.entry, minutes: summarizeTime([r.entry!]).totalMinutes, warnings: r.warnings, message: `Logged ${describe(r.entry!)}.` } };
    },
    edit_timelog(s, i, ctx = {}) {
        const id = i.id ?? i.logId;
        if (!id) throw new Error('id is required (read_timelogs lists entry ids).');
        const r = editTimeEntry(s.timeLogs, String(id), entryInput(s, i), { today: ctx.today, counters: s.counters });
        const state = commit(s, r);
        return { state, result: { success: true, entry: r.entry, warnings: r.warnings, message: `Updated ${describe(r.entry!)}.` } };
    },
    /** ▶ on a habit: one timer at a time; the start is stored in state so it survives a reload. */
    start_timer(s, i, ctx = {}) {
        const h = habitRef(s, i.habitId ?? i.habit);
        if (s.timer) {
            const running = habitsOf(activeOf(s)).find((x) => x.id === s.timer!.habitId)?.name ?? 'Another';
            if (s.timer.habitId === h.id) return { result: { success: true, timer: s.timer, message: `${h.name} timer is already running.` } };
            throw new Error(`${running} timer is running. Stop it first.`);
        }
        const timer = { habitId: h.id, start: (ctx.now ?? new Date()).toISOString() };
        return { state: { ...s, timer }, result: { success: true, timer, message: `Started ${h.name}.` } };
    },
    /** ■: ticks the habit on the day it started and saves the linked time entry. Under a minute or over a day saves nothing. */
    stop_timer(s, _i, ctx = {}) {
        if (!s.timer) throw new Error('No timer is running.');
        const { timer, ...rest } = s;
        // the routine that holds the habit, even if another routine was made active while the timer ran
        const routine = s.routines.find((r) => habitsOf(r).some((x) => x.id === timer.habitId));
        const name = routine ? habitsOf(routine).find((x) => x.id === timer.habitId)!.name : 'Removed habit';
        const minutes = Math.floor(((ctx.now ?? new Date()).getTime() - Date.parse(timer.start)) / 60_000);
        if (minutes < 1) return { state: rest, result: { success: true, message: `${name} timer stopped under a minute; nothing saved.` } };
        if (minutes >= 24 * 60) return { state: rest, result: { success: true, message: `${name} timer ran over a day, so nothing was saved. Log the real time with Log time.` } };
        const range = rangeEndingAt(ctx.now ?? new Date(), minutes);
        const r = addTimeEntry(s.timeLogs, routine ? { ...range, habitId: timer.habitId } : { ...range, note: 'Timer (habit removed)' }, { newId: ctx.newId });
        if (r.error) throw new Error(r.error);
        const routines = s.routines.map((x) => (x.id === routine?.id ? { ...x, ...setHabitDone(x, range.date, timer.habitId, true) } : x));
        return { state: { ...rest, routines, timeLogs: r.list! }, result: { success: true, entry: r.entry, warnings: r.warnings, message: routine ? `${name}: ${minutes} min logged and ticked.` : `${minutes} min logged; the habit was removed, so nothing was ticked.` } };
    },
    delete_timelog(s, i) {
        const id = i.id ?? i.logId;
        if (!id) throw new Error('id is required (read_timelogs lists entry ids).');
        const gone = s.timeLogs.find((e) => e.id === String(id));
        const state = commit(s, deleteTimeEntry(s.timeLogs, String(id)));
        return { state, result: { success: true, message: `Deleted ${describe(gone!)}.` } };
    }
};

/**
 * Timelog tools, written once (audit Phase 4 pattern): pure `(state, inputs, ctx) => {state?, result}`. The MCP server
 * and the in-app assistant/WebMCP both call these, so they cannot drift. Errors are thrown with a plain message.
 */
import type { WhatchadoinState } from '../types/schema.ts';
import { habitsOf } from '../utils/dailyGist.ts';
import { findByNameOrId } from '../utils/lookup.ts';
import { addDays, todayYmd } from '../utils/localDate.ts';
import { parseDuration } from '../utils.ts';
import { addTimeEntry, deleteTimeEntry, editTimeEntry, summarizeTime, type TimeEntry, type TimeEntryInput, type TimeResult } from '../utils/timeLog.ts';

export interface ToolCtx { today?: string; newId?: () => string }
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
    const habit = i.habitId ?? i.habit;
    if (habit) out.habitId = habitRef(s, habit).id;
    const goal = i.goalId ?? i.goal;
    if (goal) out.goalId = goalRef(s, goal).id;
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

/** "planned 30m · actual avg 38m (last 2 weeks)": quiet (enoughData false) until 3 timed sessions. */
export function habitPlannedVsActual(s: WhatchadoinState, habitId: string, today = todayYmd()) {
    const h = habitsOf(activeOf(s)).find((x) => x.id === habitId);
    const planned = h ? parseDuration((h as { time?: string }).time ?? (h as { duration?: number }).duration) : 0;
    const recent = summarizeTime(s.timeLogs, { from: addDays(today, -13), to: today, habitId }).entries;
    const avg = recent.length ? Math.round(recent.reduce((t, e) => t + e.minutes, 0) / recent.length) : null;
    return { plannedMinutes: planned, sessions: recent.length, actualAvgMinutes: avg, enoughData: recent.length >= 3 };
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
    delete_timelog(s, i) {
        const id = i.id ?? i.logId;
        if (!id) throw new Error('id is required (read_timelogs lists entry ids).');
        const gone = s.timeLogs.find((e) => e.id === String(id));
        const state = commit(s, deleteTimeEntry(s.timeLogs, String(id)));
        return { state, result: { success: true, message: `Deleted ${describe(gone!)}.` } };
    }
};

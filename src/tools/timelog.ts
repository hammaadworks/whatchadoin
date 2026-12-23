/**
 * Timelog tools, written once (audit Phase 4 pattern): pure `(state, inputs, ctx) => {state?, result}`. The MCP server
 * and the in-app assistant/WebMCP both call these, so they cannot drift. Errors are thrown with a plain message.
 */
import type { RunningTimer, WhatchadoinState } from '../types/schema.ts';
import type { ToolCtx, ToolOut } from './common.ts';
export type { ToolCtx, ToolOut, ToolResult } from './common.ts';
import { dueOn, habitsOf, templateFor } from '../utils/dailyGist.ts';
import { tickHabits } from './habits.ts';
import { findByNameOrId } from '../utils/lookup.ts';
import { addDays, todayYmd } from '../utils/localDate.ts';
import { getEffectiveHabitBlocks, parseDuration } from '../utils.ts';
import { MISSED_WINDOW_MIN } from '../utils/nowIsland.ts';
import { addTimeEntry, deleteTimeEntry, editTimeEntry, guessRange, rangeEndingAt, summarizeTime, type TimeEntry, type TimeEntryInput, type TimeResult } from '../utils/timeLog.ts';

export type TimeToolName = 'read_timelogs' | 'add_timelog' | 'edit_timelog' | 'start_timer' | 'stop_timer' | 'delete_timelog';

const activeOf = (s: Pick<WhatchadoinState, 'routines' | 'activeRoutineId'>) => s.routines.find((r) => r.id === s.activeRoutineId) ?? s.routines[0];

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

/** A habit's planned minutes (active routine), 0 if unknown. A number, so a screen can select it without re-rendering. */
export const plannedMinutes = (s: Pick<WhatchadoinState, 'routines' | 'activeRoutineId'>, habitId: string) => {
    const h = habitsOf(activeOf(s)).find((x) => x.id === habitId) as { time?: string; duration?: number } | undefined;
    return h ? parseDuration(h.time ?? h.duration) : 0;
};

/** "planned 30m · actual avg 38m (last 2 weeks)", per DAY (D97: 3 × 15 min is a 45 min day); quiet until 3 timed days. */
export function plannedVsActual(planned: number, timeLogs: TimeEntry[], habitId: string, today = todayYmd()) {
    const byDay = new Map<string, number>();
    for (const e of summarizeTime(timeLogs, { from: addDays(today, -13), to: today, habitId }).entries) byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.minutes);
    const days = [...byDay.values()];
    const avg = days.length ? Math.round(days.reduce((t, m) => t + m, 0) / days.length) : null;
    const enoughData = days.length >= 3;
    const offBy = enoughData && planned > 0 && Math.abs(avg! - planned) / planned > 0.2;
    return { plannedMinutes: planned, days: days.length, actualAvgMinutes: avg, enoughData, offBy };
}

export const habitPlannedVsActual = (s: WhatchadoinState, habitId: string, today = todayYmd()) =>
    plannedVsActual(plannedMinutes(s, habitId), s.timeLogs, habitId, today);

const habitOf = (s: Pick<WhatchadoinState, 'routines' | 'activeRoutineId'>, habitId: string) => habitsOf(activeOf(s)).find((x) => x.id === habitId);

/** D96: only habits with "Track time" on ask for minutes; every other tick is just a tick. */
export const isTracked = (s: Pick<WhatchadoinState, 'routines' | 'activeRoutineId'>, habitId: string) => habitOf(s, habitId)?.trackTime === true;
/** D106: minutes finish it only when he said so ("Tick it for me when the time is done"). */
export const isAutoDone = (s: Pick<WhatchadoinState, 'routines' | 'activeRoutineId'>, habitId: string) => isTracked(s, habitId) && habitOf(s, habitId)?.autoDone === true;

/**
 * D97, the one bank: a habit's minutes on a day = its time entries (timer, How long, ✎, Log time) + step progress
 * (+15m, the assistant's log_partial_progress). No path writes both for one session, so the sum counts each once.
 */
export function minutesOn(s: Pick<WhatchadoinState, 'routines' | 'activeRoutineId' | 'timeLogs'>, habitId: string, date: string): number {
    const logged = summarizeTime(s.timeLogs, { from: date, to: date, habitId }).totalMinutes;
    const steps = Number((activeOf(s)?.habitProgress as Record<string, Record<string, { current?: number }>> | undefined)?.[date]?.[habitId]?.current) || 0;
    return logged + steps;
}

/** D97: a tracked habit ticks itself once the day's minutes reach its planned length; an untracked one is left alone. */
export function tickIfComplete(s: WhatchadoinState, habitId: string, date: string, ctx: ToolCtx = {}): WhatchadoinState {
    const r = activeOf(s);
    const planned = plannedMinutes(s, habitId);
    if (!r || !isAutoDone(s, habitId) || planned <= 0 || minutesOn(s, habitId, date) < planned) return s;
    if ((r.dailyLogs as Record<string, Record<string, unknown>> | undefined)?.[date]?.[habitId] === true) return s;
    return tickHabits(s, date, [habitId], true, { routineId: r.id }, ctx);
}

/**
 * Offer "How long?" after a tick? Only for a tracked habit (D96), only today (a past day's time would be invented),
 * not when its timer is running (■ logs the real time), not when the setting is off, and not once the day's minutes
 * already reach the plan.
 */
export function shouldAskHowLong(s: WhatchadoinState, habitId: string, date: string, today = todayYmd()): boolean {
    if (s.settings.askHowLong === false || date !== today || s.timer?.habitId === habitId || !isTracked(s, habitId)) return false;
    const planned = plannedMinutes(s, habitId);
    return planned <= 0 || minutesOn(s, habitId, date) < planned;
}

/**
 * D101/D102, the toast's one-tap "Log": what is left of today's plan (all of it when nothing is logged; 0 when the
 * habit has no planned length, so only ✎ is offered) and when it happened (guessRange: now, or the planned slot if late).
 */
export function suggestLog(s: WhatchadoinState, habitId: string, now = new Date()) {
    const planned = plannedMinutes(s, habitId);
    const day = todayYmd();
    const minutes = planned > 0 ? Math.max(0, planned - minutesOn(s, habitId, day)) : 0;
    const r = activeOf(s);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const blocks = r ? getEffectiveHabitBlocks(templateFor(r, day)?.blocks || []).filter((b) => b.habitId === habitId).sort((a, b) => a.startTime - b.startTime) : [];
    const b = [...blocks].reverse().find((x) => x.startTime <= nowMin) ?? blocks[0];
    const slot = b ? { start: b.startTime, end: b.startTime + (Number(b.duration) || 0) } : null;
    return { minutes, range: minutes > 0 ? guessRange(now, minutes, slot, MISSED_WINDOW_MIN) /* the island's Missed window: "late" means the same everywhere */ : null };
}

/**
 * D98/D103: days in a row he showed up for a habit (ticked, a block of it ticked, or any minutes), counting only its
 * planned days; a planned day with nothing ends the run. Today counts once he shows up; until then it waits.
 */
export function streakOf(s: WhatchadoinState, habitId: string, today = todayYmd()): number {
    const r = activeOf(s);
    const h = habitOf(s, habitId);
    if (!r || !h) return 0;
    const logs = (r.dailyLogs || {}) as Record<string, Record<string, unknown>>;
    const steps = (r.habitProgress || {}) as Record<string, Record<string, { current?: number }>>;
    const logged = new Set(s.timeLogs.filter((e) => e.habitId === habitId).map((e) => e.date));
    const first = r.start && r.start < today ? r.start : today;
    let count = 0;
    for (let d = today; d >= first; d = addDays(d, -1)) {
        if (!dueOn(h, r, d)) continue;
        const day = logs[d] || {};
        const blockTicked = getEffectiveHabitBlocks(templateFor(r, d)?.blocks || []).some((b) => b.habitId === habitId && b.id && day[`instance_${b.id}`]);
        const showed = day[habitId] === true || blockTicked || logged.has(d) || (Number(steps[d]?.[habitId]?.current) || 0) > 0;
        if (showed) count++;
        else if (d !== today) break;
    }
    return count;
}

/**
 * The running timer with its routine and habit. The routine is the one it started in (stored), even after a routine
 * switch; old timers without a routineId fall back to the routine that holds the habit. `habit` is undefined if removed.
 */
export function runningTimer(s: Pick<WhatchadoinState, 'routines' | 'timer'>) {
    const timer = s.timer;
    if (!timer) return undefined;
    const holds = (r: WhatchadoinState['routines'][number]) => habitsOf(r).some((x) => x.id === timer.habitId);
    const routine = s.routines.find((r) => r.id === timer.routineId && holds(r)) ?? s.routines.find(holds);
    return { timer, routine, habit: routine ? habitsOf(routine).find((x) => x.id === timer.habitId) : undefined };
}

export const timelogTools: Record<TimeToolName, (s: WhatchadoinState, inputs: Record<string, any>, ctx?: ToolCtx) => ToolOut> = {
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
        const added = commit(s, r);
        const state = r.entry?.habitId ? tickIfComplete(added, r.entry.habitId, r.entry.date, ctx) : added;
        return { state, result: { success: true, entry: r.entry, minutes: summarizeTime([r.entry!]).totalMinutes, ticked: state !== added, warnings: r.warnings, message: `Logged ${describe(r.entry!)}.` } };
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
        const run = runningTimer(s);
        if (run) {
            if (run.timer.habitId === h.id && run.routine?.id === activeOf(s)?.id) return { result: { success: true, timer: run.timer, message: `${h.name} timer is already running.` } };
            throw new Error(`${run.habit?.name ?? 'Another'} timer is running. Stop it first.`);
        }
        const timer = { habitId: h.id, routineId: activeOf(s)!.id, start: (ctx.now ?? new Date()).toISOString() };
        return { state: { ...s, timer }, result: { success: true, timer, message: `Started ${h.name}.` } };
    },
    /** ■: ticks the habit on the day it started and saves the linked time entry. Under a minute or over a day saves nothing. */
    stop_timer(s, _i, ctx = {}) {
        const run = runningTimer(s);
        if (!run) throw new Error('No timer is running.');
        const { timer, ...rest } = s as WhatchadoinState & { timer: RunningTimer };
        const routine = run.habit ? run.routine : undefined;
        const name = run.habit?.name ?? 'Removed habit';
        const minutes = Math.floor(((ctx.now ?? new Date()).getTime() - Date.parse(timer.start)) / 60_000);
        if (minutes < 1) return { state: rest, result: { success: true, message: `${name} timer stopped under a minute; nothing saved.` } };
        if (minutes >= 24 * 60) return { state: rest, result: { success: true, message: `${name} timer ran over a day, so nothing was saved. Log the real time with Log time.` } };
        const range = rangeEndingAt(ctx.now ?? new Date(), minutes);
        const r = addTimeEntry(s.timeLogs, routine ? { ...range, habitId: timer.habitId } : { ...range, note: 'Timer (habit removed)' }, { newId: ctx.newId });
        if (r.error) throw new Error(r.error);
        const logged = { ...rest, timeLogs: r.list! };
        // a tracked habit with a plan ticks only when the day's minutes reach it (D97), and only if "Done when time is
        // reached" is on (D106); tracked without it = minutes only, he ticks it; an untracked habit ticks on ■ as before
        const tracked = !!routine && isTracked(logged, timer.habitId) && (plannedMinutes(logged, timer.habitId) > 0 || !isAutoDone(logged, timer.habitId));
        const wasDone = (routine?.dailyLogs as Record<string, Record<string, unknown>> | undefined)?.[range.date]?.[timer.habitId] === true;
        const state = !routine ? logged : tracked ? tickIfComplete(logged, timer.habitId, range.date, ctx)
            : tickHabits(logged, range.date, [timer.habitId], true, { routineId: routine.id }, ctx);
        // true only when ■ changed the tick, so its Undo never unticks a habit that was already done
        const ticked = !!routine && !wasDone && (!tracked || state !== logged);
        const total = tracked ? minutesOn(state, timer.habitId, range.date) : 0;
        const planned = tracked ? plannedMinutes(state, timer.habitId) : 0;
        const message = !routine ? `${minutes} min logged; the habit was removed, so nothing was ticked.`
            : tracked && !ticked ? `${name}: ${minutes} min logged (${total} / ${planned} min today).`
            : `${name}: ${minutes} min logged and ticked.`;
        return { state, result: { success: true, entry: r.entry, warnings: r.warnings, ticked, message } };
    },
    delete_timelog(s, i) {
        const id = i.id ?? i.logId;
        if (!id) throw new Error('id is required (read_timelogs lists entry ids).');
        const gone = s.timeLogs.find((e) => e.id === String(id));
        const state = commit(s, deleteTimeEntry(s.timeLogs, String(id)));
        return { state, result: { success: true, message: `Deleted ${describe(gone!)}.` } };
    }
};

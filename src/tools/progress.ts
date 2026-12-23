/**
 * Habit engine tools, written once (Phase 4; the MCP's handlers were the reference): what is lagging, filling past days
 * from a surplus, and partial progress. Lagging follows the Daily Gist's rule: only days a habit was due, and past days
 * only for habits that carry over.
 */
import type { Habit, Routine } from '../types/routine.ts';
import type { WhatchadoinState } from '../types/schema.ts';
import { carriesOver, dueOn, habitsOf, stampDoneAt } from '../utils/dailyGist.ts';
import { datesBetween, todayYmd } from '../utils/localDate.ts';
import {nowIso, type SharedTool, type ToolCtx} from './common.ts';
import { habitMinutes } from './reads.ts';
import { summarizeTime } from '../utils/timeLog.ts';

type Logs = Record<string, Record<string, boolean>>;
type Progress = Record<string, Record<string, { current: number; target: number; unit: string; updatedAt?: string }>>;

const dayOf = (ctx: ToolCtx = {}) => ctx.today ?? todayYmd();
const matches = (h: Habit, q: string) => !!h.name && h.name.toLowerCase().includes(q);
const datesOf = (r: Routine, today: string) => { const d = datesBetween(r.start || today, today); return d.length ? d : [today]; };
const routineByIdOrName = (s: WhatchadoinState, q: string) => s.routines.find((r) => r.id === q || r.name?.toLowerCase().includes(q.toLowerCase()));
const withRoutine = (s: WhatchadoinState, r: Routine): WhatchadoinState => ({ ...s, routines: s.routines.map((x) => (x.id === r.id ? r : x)) });
const activeOf = (s: WhatchadoinState) => s.routines.find((r) => r.id === s.activeRoutineId) ?? s.routines[0];

export const progressTools = {
    read_lagging: (s, i = {}, ctx = {}) => {
        const q = String(i.habitName || '').toLowerCase().trim();
        const r = i.routineId ? routineByIdOrName(s, String(i.routineId)) : activeOf(s);
        if (!r) throw new Error('No routine found.');
        const today = dayOf(ctx);
        const habits = q ? habitsOf(r).filter((h) => matches(h, q)) : habitsOf(r);
        if (q && !habits.length) throw new Error(`Habit '${i.habitName}' not found in routine '${r.name}'.`);
        const logs = (r.dailyLogs || {}) as Logs;
        const progress = (r.habitProgress || {}) as Progress;
        const lagging = datesOf(r, today).flatMap((d) => habits
            .filter((h) => dueOn(h, r, d) && (d >= today || carriesOver(h)) && logs[d]?.[h.id] !== true)
            .map((h) => {
                const total = habitMinutes(h);
                // D98: the rest of a partial day carries over; logged minutes count toward it (D97 one bank)
                const left = Math.max(0, total - (progress[d]?.[h.id]?.current || 0) - summarizeTime(s.timeLogs, { from: d, to: d, habitId: h.id }).totalMinutes);
                return { date: d, habitId: h.id, habitName: h.name, durationMinutes: total, remainingMinutes: left > 0 ? left : total };
            }));
        if (!lagging.length) {
            return { result: { routineName: r.name, hasLag: false, message: q ? `Great job! No lagging days found for '${q}' in '${r.name}'.` : `All caught up! No lagging habits found in '${r.name}'.` } };
        }
        const oldest = lagging[0]!;
        const singleFocus = i.scope !== 'all_lagging';
        return {
            result: {
                routineName: r.name, hasLag: true, singleFocus,
                oldestLag: { date: oldest.date, habitName: oldest.habitName, durationMinutes: oldest.remainingMinutes },
                totalLaggingInstances: lagging.length,
                allLaggingDays: singleFocus ? undefined : lagging,
                message: `You have ${oldest.remainingMinutes} minutes of '${oldest.habitName}' to be done on ${oldest.date}.`
            }
        };
    },

    /** Spends `durationMinutes` on the oldest unfinished days of matching habits (0 = complete the oldest open day). */
    auto_fill_habit: (s, i, ctx = {}) => {
        const q = String(i.habitName || '').toLowerCase().trim();
        if (!q) throw new Error('habitName is required.');
        const today = dayOf(ctx);
        const minutes = Number(i.durationMinutes) || 0;
        const active = activeOf(s);
        const targets = i.routineId
            ? s.routines.filter((r) => r.id === i.routineId || r.name?.toLowerCase().includes(String(i.routineId).toLowerCase()))
            : [active, ...s.routines.filter((r) => r.id !== active?.id)].filter((r): r is Routine => !!r);
        let left = minutes;
        let state = s;
        const filled: Array<Record<string, unknown>> = [];
        for (const r0 of targets) {
            const habits = habitsOf(r0).filter((h) => matches(h, q));
            if (!habits.length) continue;
            const logs: Logs = { ...(r0.dailyLogs as Logs) };
            const progress: Progress = { ...(r0.habitProgress as Progress) };
            let doneAt = r0.doneAt;
            const dates = datesOf(r0, today);
            const set = (d: string, h: Habit, current: number, target: number) => {
                logs[d] = { ...(logs[d] || {}), [h.id]: current >= target };
                doneAt = stampDoneAt(doneAt, d, h.id, current >= target, nowIso(ctx)); // a backfill says when it was filled (D150)
                progress[d] = { ...(progress[d] || {}), [h.id]: { current, target, unit: 'minutes', updatedAt: nowIso(ctx) } };
            };
            for (const h of habits) {
                const target = habitMinutes(h);
                if (minutes === 0) {
                    const d = dates.find((x) => !logs[x]?.[h.id]) || today;
                    set(d, h, target, target);
                    filled.push({ routine: r0.name, habit: h.name, date: d, minutesFilled: target });
                    break;
                }
                for (const d of dates) {
                    if (left <= 0) break;
                    if (logs[d]?.[h.id] === true) continue;
                    const current = progress[d]?.[h.id]?.current || 0;
                    const give = Math.min(left, Math.max(0, target - current));
                    left -= give;
                    set(d, h, current + give, target);
                    filled.push({ routine: r0.name, habit: h.name, date: d, minutesFilled: give, completed: current + give >= target });
                }
            }
            state = withRoutine(state, { ...r0, dailyLogs: logs, habitProgress: progress, ...(doneAt ? { doneAt } : {}) });
        }
        const message = filled.length
            ? `Filled ${filled.map((f) => `${f.habit} on ${f.date} (${f.minutesFilled}m)`).join(', ')}${left > 0 ? `. Surplus ${left}m available.` : '.'}`
            : `No matching incomplete habits found for '${i.habitName}'.`;
        return { ...(filled.length ? { state } : {}), result: { success: filled.length > 0, surplusMinutesRemaining: left, filled, message } };
    },

    /**
     * Adds progress to a habit for a day (ticks it when the target is met). Counters are never moved by a name match
     * (his rule 2026-12-07: "Walk" matched three walk habits); it never writes a time entry (ranges go to add_timelog).
     */
    log_partial_progress: (s, i, ctx = {}) => {
        const q = String(i.habitName || '').toLowerCase().trim();
        const amount = Number(i.progressAmount) || 0;
        const unit = i.unit || 'minutes';
        const today = dayOf(ctx);
        const date = i.date || today;
        const active = activeOf(s)!;
        const habit = habitsOf(active).find((h) => h.id === i.habitId || (q && matches(h, q)));
        if (!habit) throw new Error(`Habit '${i.habitName || i.habitId}' not found.`);
        const target = habitMinutes(habit);
        const progress = active.habitProgress as Progress | undefined;
        const current = Math.max(0, (progress?.[date]?.[habit.id]?.current || 0) + amount);
        // D97 one bank: the day's time entries count toward the plan too
        const logged = summarizeTime(s.timeLogs, { from: date, to: date, habitId: habit.id }).totalMinutes;
        const logs = active.dailyLogs as Logs | undefined;
        // a step never unticks: a habit already done stays done (untick is toggle_habit_log's job)
        const done = logs?.[date]?.[habit.id] === true || current + logged >= target;
        const state = withRoutine(s, {
            ...active,
            dailyLogs: { ...logs, [date]: { ...(logs?.[date] || {}), [habit.id]: done } },
            // the progress that completes it is its tick (D150); a habit already done keeps its first time
            ...(done && logs?.[date]?.[habit.id] !== true ? { doneAt: stampDoneAt(active.doneAt, date, habit.id, true, nowIso(ctx)) } : {}),
            habitProgress: { ...progress, [date]: { ...(progress?.[date] || {}), [habit.id]: { current, target, unit, updatedAt: nowIso(ctx) } } }
        });
        const remaining = Math.max(0, target - current - logged);
        return {
            state,
            result: { success: true, habitName: habit.name, date, logged: current + logged, target, remaining, completed: done, message: done ? `Habit '${habit.name}' is now 100% complete for ${date}!` : `Logged ${amount} ${unit} for '${habit.name}'. ${remaining} ${unit} remaining.` }
        };
    }
} satisfies Record<string, SharedTool>;


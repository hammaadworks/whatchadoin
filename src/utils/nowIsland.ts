/**
 * The top bar's "Now island" (his picks, 2026-12-08): ONE item at a time from today's timeline —
 * the current unticked habit, else the one skipped most recently (ended within the hour), else the next one.
 */
export const MISSED_WINDOW_MIN = 60;
export const PICK_LABEL = {now: 'Now', missed: 'Missed', next: 'Next'} as const;
/** a current habit not started this long after its start gets a soft accent */
export const NUDGE_AFTER_MIN = 10;

export interface IslandHabit { id: string; name: string; startTime: number | null; endTime: number | null; done: boolean }

export type IslandPick =
    | { kind: 'now'; habit: IslandHabit; late: boolean }
    | { kind: 'missed'; habit: IslandHabit }
    | { kind: 'next'; habit: IslandHabit; inMinutes: number }
    | null;

/** `habits` are today's (buildDailyGist order); `now` is minutes since midnight. */
export function pickIslandItem(habits: IslandHabit[], now: number): IslandPick {
    const timed = habits.filter(h => !h.done && h.startTime !== null && h.endTime !== null && h.endTime > h.startTime) as
        Array<IslandHabit & { startTime: number; endTime: number }>;
    const current = timed.find(h => h.startTime <= now && now < h.endTime);
    if (current) return { kind: 'now', habit: current, late: now - current.startTime >= NUDGE_AFTER_MIN };
    const missed = timed
        .filter(h => h.endTime <= now && now - h.endTime <= MISSED_WINDOW_MIN)
        .sort((a, b) => b.endTime - a.endTime)[0];
    if (missed) return { kind: 'missed', habit: missed };
    const next = timed.filter(h => h.startTime > now).sort((a, b) => a.startTime - b.startTime)[0];
    return next ? { kind: 'next', habit: next, inMinutes: next.startTime - now } : null;
}

/** "25m", "1h 05m" */
export const countdown = (min: number) => (min < 60 ? `${min}m` : `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`);

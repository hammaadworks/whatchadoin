/**
 * Pure counter maths, shared by the app (counterStore) and the MCP server (2026-12-07 audit: the MCP had a hand-ported
 * copy that rolled a counter with no cadence over daily while the app did it weekly). No storage, no browser APIs.
 */
import type { CounterItem } from '../types/counter';
import { clearStepsIfReset } from './counterSteps.ts';
import { addDays, sundayOf } from './localDate.ts';

export const DEFAULT_PRESET_COUNTERS: CounterItem[] = [];

/**
 * Returns the target count active for the given date, accounting for targetHistory.
 */
export function getTargetForDate(counter: CounterItem, dateStr: string): number {
    // counters saved by older versions used `target`
    const base = Number(counter.targetCount ?? (counter as { target?: number }).target ?? 0) || 0;
    if (!counter.targetHistory || counter.targetHistory.length === 0) {
        return base;
    }

    // Sort ascending by effectiveDate
    const sorted = [...counter.targetHistory].sort((a, b) =>
        a.effectiveDate.localeCompare(b.effectiveDate)
    );

    let active = base;
    for (const entry of sorted) {
        if (dateStr >= entry.effectiveDate) {
            active = entry.targetCount;
        }
    }
    return active;
}

/**
 * Space-Saving Rollover:
 * When midnight arrives or when the user opens the app the next day (or after several days),
 * this rolls over elapsed days/weeks into `backlog` without saving unbounded daily logs!
 * Backlog(Day N) = Backlog(Day N - 1) + Target(Day N) - Did(Day N).
 */
export function rolloverCounterIfNeeded(counter: CounterItem, todayStr: string): CounterItem {
    // Any-order umbrella items (e.g. Workout) start each new period at 0 along with the total.
    return clearStepsIfReset(rolloverCounterBase(counter, todayStr));
}

function rolloverCounterBase(counter: CounterItem, todayStr: string): CounterItem {
    if (counter.cadence === 'total') {
        return {
            ...counter,
            lastActiveDate: counter.lastActiveDate || todayStr,
            todayCount: counter.todayCount || 0,
            backlog: 0,
            pastDaysCount: counter.pastDaysCount || 0,
            pastTotalDid: counter.pastTotalDid || 0,
            todayEvents: counter.todayEvents || []
        };
    }

    if (!counter.lastActiveDate) {
        return {
            ...counter,
            lastActiveDate: todayStr,
            todayCount: counter.todayCount || 0,
            backlog: counter.backlog || 0,
            pastDaysCount: counter.pastDaysCount || 0,
            pastTotalDid: counter.pastTotalDid || 0,
            todayEvents: counter.todayEvents || []
        };
    }

    if (counter.cadence !== 'weekly') { // daily, and the default when cadence is missing (as when counters are created and loaded)
        if (counter.lastActiveDate >= todayStr) {
            return counter;
        }

        let cur = counter.lastActiveDate;
        let runningBacklog = counter.backlog || 0;
        let pastDaysCount = counter.pastDaysCount || 0;
        let pastTotalDid = counter.pastTotalDid || 0;

        // 1. Commit the active day that just closed (lastActiveDate)
        const dayTarget = getTargetForDate(counter, cur);
        const dayDid = counter.todayCount || 0;
        runningBacklog += (dayTarget - dayDid);
        pastDaysCount += 1;
        pastTotalDid += dayDid;

        // 2. Advance to the next day
        cur = addDays(cur, 1);

        // 3. For any intermediate missed days where user did 0:
        while (cur < todayStr) {
            const skippedTarget = getTargetForDate(counter, cur);
            runningBacklog += skippedTarget;
            pastDaysCount += 1;
            cur = addDays(cur, 1);
        }

        return {
            ...counter,
            lastActiveDate: todayStr,
            todayCount: 0,
            backlog: runningBacklog,
            pastDaysCount,
            pastTotalDid,
            todayEvents: []
        };
    } else {
        // Weekly cadence (starts on Sunday)
        const lastSun = sundayOf(counter.lastActiveDate);
        const todaySun = sundayOf(todayStr);

        if (lastSun >= todaySun) {
            return {
                ...counter,
                lastActiveDate: todayStr
            };
        }

        let curSun = lastSun;
        let runningBacklog = counter.backlog || 0;
        let pastWeeksCount = counter.pastDaysCount || 0;
        let pastTotalDid = counter.pastTotalDid || 0;

        // Commit previous week
        const weekTarget = getTargetForDate(counter, curSun);
        const weekDid = counter.todayCount || 0;
        runningBacklog += (weekTarget - weekDid);
        pastWeeksCount += 1;
        pastTotalDid += weekDid;

        // Advance 7 days
        curSun = addDays(curSun, 7);

        // Advance any intermediate skipped weeks
        while (curSun < todaySun) {
            const skippedTarget = getTargetForDate(counter, curSun);
            runningBacklog += skippedTarget;
            pastWeeksCount += 1;
            curSun = addDays(curSun, 7);
        }

        return {
            ...counter,
            lastActiveDate: todayStr,
            todayCount: 0,
            backlog: runningBacklog,
            pastDaysCount: pastWeeksCount,
            pastTotalDid,
            todayEvents: []
        };
    }
}

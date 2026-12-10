/**
 * Pure counter maths, shared by the app (counterStore) and the MCP server (2026-12-07 audit: the MCP had a hand-ported
 * copy that rolled a counter with no cadence over daily while the app did it weekly). No storage, no browser APIs.
 */
import type { CounterItem } from '../types/counter';
import { carryStepsOver, clearStepsIfReset } from './counterSteps.ts';
import { addDays, sundayOf } from './localDate.ts';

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
export function rolloverCounterIfNeeded(counter: CounterItem, todayStr: string, isActive?: (date: string) => boolean): CounterItem {
    // Any-order umbrella items (e.g. Workout) start each new period at 0 along with the total.
    const rolled = rolloverCounterBase(counter, todayStr, isActive ?? (() => true));
    const periods = (rolled.pastDaysCount || 0) - (counter.pastDaysCount || 0);
    const closed = periods > 0 || (rolled.pastTotalDid || 0) !== (counter.pastTotalDid || 0);
    // Each item carries its own shortfall into the next period (his ask 2026-12-10).
    const carried = closed && counter.steps?.length && counter.cadence !== 'total' ? { ...rolled, steps: carryStepsOver(counter, periods) } : rolled;
    return clearStepsIfReset(carried);
}

/**
 * `isActive`: does this day add a target? (D107: a routine counter only on its routine's days and templates; see
 * utils/counterScope). An inactive day adds no target and is not counted as a past day; a count made on it still counts.
 * A weekly period is active when any of its days is.
 */
function rolloverCounterBase(counter: CounterItem, todayStr: string, isActive: (date: string) => boolean): CounterItem {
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

        // 1. Commit the day that just closed (lastActiveDate)
        const dayTarget = isActive(cur) ? getTargetForDate(counter, cur) : 0;
        const dayDid = counter.todayCount || 0;
        runningBacklog += (dayTarget - dayDid);
        if (isActive(cur)) pastDaysCount += 1;
        pastTotalDid += dayDid;

        // 2. Advance to the next day
        cur = addDays(cur, 1);

        // 3. For any intermediate missed days where user did 0:
        while (cur < todayStr) {
            if (isActive(cur)) {
                runningBacklog += getTargetForDate(counter, cur);
                pastDaysCount += 1;
            }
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

        const weekActive = (sun: string) => [0, 1, 2, 3, 4, 5, 6].some(i => isActive(addDays(sun, i)));

        // Commit previous week
        const weekTarget = weekActive(curSun) ? getTargetForDate(counter, curSun) : 0;
        const weekDid = counter.todayCount || 0;
        runningBacklog += (weekTarget - weekDid);
        if (weekActive(curSun)) pastWeeksCount += 1;
        pastTotalDid += weekDid;

        // Advance 7 days
        curSun = addDays(curSun, 7);

        // Advance any intermediate skipped weeks
        while (curSun < todaySun) {
            if (weekActive(curSun)) {
                runningBacklog += getTargetForDate(counter, curSun);
                pastWeeksCount += 1;
            }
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

/** Did the counter reach its goal in the period holding `dateStr`? A limit (isNegative) is met while at or under it. */
export function counterMetOn(counter: CounterItem, dateStr: string, isActive?: (date: string) => boolean): boolean {
    const c = rolloverCounterIfNeeded(counter, dateStr, isActive);
    const target = c.cadence === 'total' ? Number(c.targetCount) || 0 : getTargetForDate(c, dateStr);
    const count = c.todayCount || 0;
    return c.isNegative ? count <= target : target > 0 && count >= target;
}

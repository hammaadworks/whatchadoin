/**
 * Pure counter maths, shared by the app (counterStore) and the MCP server (2026-12-07 audit: the MCP had a hand-ported
 * copy that rolled a counter with no cadence over daily while the app did it weekly). No storage, no browser APIs.
 */
import type { CounterItem } from '../types/counter';
import { clearStepsIfReset } from './counterSteps';

export function getTodayDateStr(): string {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

export function formatDisplayDate(dateStr: string): string {
    const today = getTodayDateStr();
    if (dateStr === today) return 'Today';

    const [y = 2026, m = 1, d = 1] = dateStr.split('-').map(Number);
    const targetDate = new Date(y, m - 1, d);
    const todayDate = new Date();
    const diffDays = Math.round((targetDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays === -1) return 'Yesterday';
    if (diffDays === 1) return 'Tomorrow';

    return targetDate.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric'
    });
}

export function addDays(dateStr: string, days: number): string {
    const [y = 2026, m = 1, d = 1] = dateStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    date.setDate(date.getDate() + days);
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

/**
 * Standard week starts on Sunday (day 0 = Sunday).
 * Returns the Sunday date string ('YYYY-MM-DD') for the week containing dateStr.
 */
export function getSundayDate(dateStr: string): string {
    const [y = 2026, m = 1, d = 1] = dateStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const day = date.getDay(); // 0 is Sunday, 1 is Monday ... 6 is Saturday
    date.setDate(date.getDate() - day);
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

/**
 * Returns 7 date strings (Sunday .. Saturday) for the week containing dateStr.
 */
export function getWeekDates(dateStr: string): string[] {
    const sundayStr = getSundayDate(dateStr);
    const week: string[] = [];
    for (let i = 0; i < 7; i++) {
        week.push(addDays(sundayStr, i));
    }
    return week;
}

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
        const lastSun = getSundayDate(counter.lastActiveDate);
        const todaySun = getSundayDate(todayStr);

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

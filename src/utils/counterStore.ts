import {dispatchAppEvent} from './events';
import type {CounterItem, CounterEvent} from '../types/counter';

import { storageManager } from '../services/storageManager';

import { recordCounterDelta as recordDelta, resetCounter, withTargetFromToday } from '../tools/counters';

export * from './counterModel';
import { beatStatus, carriesOver, COUNTER_CADENCES, getTargetForDate, measureOf, periodEnd, winRule } from './counterModel';
import { rolloverScoped } from './counterScope';
import { datesBetween, todayYmd } from './localDate';

export function loadCounters(): CounterItem[] {
    const todayStr = todayYmd();
    try {
        const counters = storageManager.getCounters();
        const routines = storageManager.getRoutines();
        if (Array.isArray(counters) && counters.length > 0) {
            let changed = false;
            const updated = counters.map((item: CounterItem) => {
                const normalized: CounterItem = {
                    ...item,
                    cadence: COUNTER_CADENCES.includes(item.cadence) ? item.cadence : 'daily',
                    backlog: item.cadence === 'total' ? 0 : (typeof item.backlog === 'number' ? item.backlog : 0),
                    todayCount: typeof item.todayCount === 'number' ? item.todayCount : 0,
                    lastActiveDate: item.lastActiveDate || todayStr,
                    pastDaysCount: item.pastDaysCount || 0,
                    pastTotalDid: item.pastTotalDid || 0,
                    todayEvents: item.todayEvents || []
                };
                const rolled = rolloverScoped(normalized, todayStr, routines);
                if (rolled.lastActiveDate !== item.lastActiveDate || rolled.backlog !== item.backlog || rolled.todayCount !== item.todayCount) {
                    changed = true;
                }
                return rolled;
            });
            if (changed) {
                saveCounters(updated);
            }
            return updated;
        }
    } catch (e) {
        console.error('Failed to load counters from storage', e);
    }

    return [];
}

/** The counter rolled over to today with its active days (D107); the one rollover every app write starts from. */
export const rolledNow = (c: CounterItem): CounterItem => rolloverScoped(c, todayYmd(), storageManager.getRoutines());

/** Today's counters for reading during render: rolled over in memory, never saved (a save while rendering re-renders others). */
export const currentCounters = (): CounterItem[] => storageManager.getCounters().map(rolledNow);

export function saveCounters(counters: CounterItem[]): void {
    try {
        storageManager.updateCounters(counters);
        dispatchAppEvent('whatchadoin_counters_updated');
    } catch (e) {
        console.error('Failed to save counters', e);
    }
}

/**
 * Updates a counter's target with historical scoping.
 * scope: 'from_today' (default) -> sets new target effective from effectiveDate onwards. Backlog remains intact!
 * scope: 'all' -> updates baseline targetCount, clears targetHistory, and retroactively updates backlog.
 */
export function updateCounterTarget(
    counters: CounterItem[],
    counterId: string,
    newTarget: number,
    scope: 'from_today' | 'all',
    effectiveDate: string
): CounterItem[] {
    const updated = counters.map(item => {
        if (item.id !== counterId) return item;

        if (item.cadence === 'total' || scope !== 'all') return withTargetFromToday(item, newTarget, effectiveDate);

        // 'all': the new target counts for every past day too, so the backlog is recalculated
        const backlog = (item.pastDaysCount || 0) * newTarget - (item.pastTotalDid || 0);
        return { ...item, targetCount: newTarget, targetHistory: [], backlog };
    });

    saveCounters(updated);
    return updated;
}

/**
 * Records a count change (increment/decrement) and appends an audit event for today.
 */
export function recordCounterDelta(
    counters: CounterItem[],
    counterId: string,
    delta: number,
    why?: string,
    itemIndex?: number
): CounterItem[] {
    // roll over with the counter's active days first (D107): a counter loaded yesterday must not gain a stray target
    const updated = counters.map(item => (item.id === counterId ? recordDelta(rolledNow(item), delta, why, itemIndex) : item));
    saveCounters(updated);
    return updated;
}

/** Clears only the carried-over amount from past periods; today's count is kept. */
export function clearCounterBacklog(counter: CounterItem, todayStr: string): CounterItem {
    return { ...rolloverScoped(counter, todayStr, storageManager.getRoutines()), backlog: 0 };
}

export function resetCounterDay(
    counters: CounterItem[],
    counterId: string
): CounterItem[] {
    const updated = counters.map(item => (item.id === counterId ? resetCounter(rolledNow(item)) : item));
    saveCounters(updated);
    return updated;
}

export interface CounterStats {
    effectiveTarget: number;
    todayTarget: number;
    todayCount: number;
    backlog: number;
    totalTargetSoFar: number;
    totalDidSoFar: number;
    targetToday: number;
    remainingToday: number;
    isMet: boolean;
    percentage: number;
    weekTotal: number;
    avg7Days: number;
    dailyPace?: number;
    events: CounterEvent[];
}

/**
 * Calculates current pacing, remaining targets, and live backlog.
 * Formula:
 * Carried over (live) = what past periods left, less anything done today beyond today's target (his rule
 * 2026-12-10: "target is today, carried over is for the past"; today's own shortfall moves over only at rollover).
 * Exactly verifies:
 * Day 1: Target 10, Did 2 -> Backlog = 8
 * Day 2: Target 10, Did 0 -> Backlog = 18
 * Day 3: Target 10, Did 25 -> Backlog = 3
 * Day 4: Target 10, Did 15 -> Backlog = -2
 * Day 5: Target 10, Did 7 -> Backlog = 1
 * Day 6: Target 20, Did 21 -> Backlog = 0
 * Day 7: Target 20, Did 15 -> Backlog = 5
 * Day 8: Target 20, Did 30 -> Backlog = -5
 * Day 9: Target 20, Did 30 -> Backlog = -15
 * Day 10: Target 20, Did 5 -> Backlog = 0
 */
/** What past periods left, less today's extra beyond `target` (extra pays it off live). */
export const carriedOverLive = (stored: number, target: number, did: number) =>
    Math.round((stored - Math.max(0, did - target)) * 10000) / 10000;

export function calculateCounterStats(
    counter: CounterItem,
    dateStr: string,
    /** false: the period adds no target (D107, a routine counter off its days); counts made are extras */
    periodActive = true
): CounterStats {
    if (counter.cadence === 'total') {
        const target = counter.targetCount;
        const currentCount = counter.todayCount || 0;
        const remaining = Math.max(0, target - currentCount);
        let isMet = false;
        let percentage = 0;

        if (counter.isNegative) {
            isMet = currentCount <= target;
            percentage = target > 0 ? Math.min(100, Math.round((currentCount / target) * 100)) : (currentCount === 0 ? 100 : 0);
        } else {
            isMet = currentCount >= target;
            percentage = target > 0 ? Math.min(100, Math.round((currentCount / target) * 100)) : 100;
        }

        return {
            effectiveTarget: target,
            todayTarget: target,
            todayCount: currentCount,
            backlog: 0,
            totalTargetSoFar: target,
            totalDidSoFar: currentCount,
            targetToday: target,
            remainingToday: remaining,
            isMet,
            percentage,
            weekTotal: currentCount,
            avg7Days: currentCount,
            events: counter.todayEvents || []
        };
    }

    if (winRule(counter) === 'beat') {
        // no fixed target and nothing carried over: this period against the last one (the bar)
        const b = beatStatus(counter);
        return {
            effectiveTarget: 0, todayTarget: 0, todayCount: b.value, backlog: 0, totalTargetSoFar: 0,
            totalDidSoFar: (counter.pastTotalDid || 0) + b.value, targetToday: 0, remainingToday: 0, isMet: b.met,
            percentage: b.bar ? Math.min(100, Math.round((b.value / b.bar) * 100)) : 0,
            weekTotal: b.value, avg7Days: b.value, events: counter.todayEvents || []
        };
    }

    const effectiveTarget = periodActive ? getTargetForDate(counter, dateStr) : 0;
    const todayCount = counter.todayCount || 0;

    let targetToday = effectiveTarget;
    let remainingToday = Math.max(0, Math.round((effectiveTarget - todayCount) * 10000) / 10000);
    let isMet = false;
    let percentage = 0;
    let weekTotal = todayCount;
    let dailyPace: number | undefined = undefined;

    // best/latest counters carry nothing over (a best set is not a sum to make up)
    const backlog = carriesOver(counter) ? carriedOverLive(counter.backlog || 0, effectiveTarget, todayCount) : 0;

    if (counter.cadence === 'daily') {
        targetToday = effectiveTarget;
        remainingToday = Math.max(0, targetToday - todayCount);

        if (counter.isNegative) {
            isMet = todayCount <= targetToday;
            percentage = targetToday > 0 ? Math.min(100, Math.round((todayCount / targetToday) * 100)) : (todayCount === 0 ? 100 : 0);
        } else {
            isMet = todayCount >= targetToday;
            percentage = targetToday > 0 ? Math.min(100, Math.round((todayCount / targetToday) * 100)) : 100;
        }
    } else {
        // Weekly (from the week start day), monthly, yearly: the pace spreads what is left over the period's remaining days
        const daysRemaining = datesBetween(dateStr, periodEnd(counter.cadence, dateStr), 400).length; // includes today
        const neededForWeek = Math.max(0, effectiveTarget - todayCount);
        dailyPace = measureOf(counter) !== 'total' ? undefined : daysRemaining > 0 ? Math.ceil(neededForWeek / daysRemaining) : 0; // no pace for a best or latest

        targetToday = effectiveTarget;
        remainingToday = Math.max(0, Math.round((effectiveTarget - todayCount) * 10000) / 10000);

        if (counter.isNegative) {
            isMet = todayCount <= effectiveTarget;
            percentage = effectiveTarget > 0 ? Math.min(100, Math.round((todayCount / effectiveTarget) * 100)) : (todayCount === 0 ? 100 : 0);
        } else {
            isMet = todayCount >= effectiveTarget;
            percentage = effectiveTarget > 0 ? Math.min(100, Math.round((todayCount / effectiveTarget) * 100)) : 100;
        }
    }

    const pastCount = counter.pastDaysCount || 0;
    const pastDid = counter.pastTotalDid || 0;
    const totalTargetSoFar = (pastCount * effectiveTarget) + effectiveTarget;
    const totalDidSoFar = pastDid + todayCount;

    // Approximate 7-day average from past did + today
    const totalDaysConsidered = Math.max(1, Math.min(7, pastCount + 1));
    const avg7Days = Math.round((totalDidSoFar / totalDaysConsidered) * 10) / 10;

    return {
        effectiveTarget,
        todayTarget: targetToday,
        todayCount,
        backlog,
        totalTargetSoFar,
        totalDidSoFar,
        targetToday,
        remainingToday,
        isMet,
        percentage,
        weekTotal,
        avg7Days,
        dailyPace,
        events: counter.todayEvents || []
    };
}

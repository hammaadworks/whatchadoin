import {dispatchAppEvent} from './events';
import type {
    CounterItem,
    CounterLogsMap,
    CounterEvent,
    TargetHistoryEntry
} from '../types/counter';

import { storageManager } from '../services/storageManager';
import { applyStepDelta, clearStepsIfReset } from './counterSteps';

export const COUNTERS_STORAGE_KEY = 'whatchadoin_counters';

export * from './counterModel';
import { getTargetForDate, rolloverCounterIfNeeded } from './counterModel';
import { todayYmd } from './localDate';

export function loadCounters(): CounterItem[] {
    const todayStr = todayYmd();
    try {
        const counters = storageManager.getCounters();
        if (Array.isArray(counters) && counters.length > 0) {
            let changed = false;
            const updated = counters.map((item: CounterItem) => {
                const normalized: CounterItem = {
                    ...item,
                    cadence: item.cadence === 'weekly' ? 'weekly' : item.cadence === 'total' ? 'total' : 'daily',
                    backlog: item.cadence === 'total' ? 0 : (typeof item.backlog === 'number' ? item.backlog : 0),
                    todayCount: typeof item.todayCount === 'number' ? item.todayCount : 0,
                    lastActiveDate: item.lastActiveDate || todayStr,
                    pastDaysCount: item.pastDaysCount || 0,
                    pastTotalDid: item.pastTotalDid || 0,
                    todayEvents: item.todayEvents || []
                };
                const rolled = rolloverCounterIfNeeded(normalized, todayStr);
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

export function saveCounters(counters: CounterItem[]): void {
    try {
        storageManager.updateCounters(counters);
        dispatchAppEvent('whatchadoin_counters_updated');
    } catch (e) {
        console.error('Failed to save counters', e);
    }
}

// Backward compatibility stub (all state is stored right on CounterItem now!)
export function loadCounterLogs(): CounterLogsMap {
    return {};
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

        if (item.cadence === 'total') {
            return {
                ...item,
                targetCount: newTarget,
                targetHistory: [],
                backlog: 0
            };
        }

        if (scope === 'all') {
            const pastCount = item.pastDaysCount || 0;
            const pastDid = item.pastTotalDid || 0;
            const recalculatedBacklog = (pastCount * newTarget) - pastDid;

            return {
                ...item,
                targetCount: newTarget,
                targetHistory: [],
                backlog: recalculatedBacklog
            };
        }

        // 'from_today' (default)
        const existingHistory = item.targetHistory || [];
        const filtered = existingHistory.filter(h => h.effectiveDate !== effectiveDate);
        const newHistory: TargetHistoryEntry[] = [
            ...filtered,
            { effectiveDate, targetCount: newTarget }
        ].sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));

        return {
            ...item,
            targetHistory: newHistory
        };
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
    const todayStr = todayYmd();
    const updated = counters.map(item => {
        if (item.id !== counterId) return item;

        // Rollover if needed
        const rolled = rolloverCounterIfNeeded(item, todayStr);
        // Umbrella counters: the tap lands on one item (any order) or fills items in turn (in order)
        const stepped = applyStepDelta(rolled, delta, itemIndex);
        if (stepped.steps && stepped.delta === 0) return { ...rolled, steps: stepped.steps };
        delta = stepped.delta;
        if (!why && stepped.itemName && rolled.stepOrder === 'any') why = stepped.itemName;
        // Round to 4 decimal places to prevent floating-point precision artifacts (e.g. 0.1 + 0.2 = 0.30000000000000004)
        const rawNew = (rolled.todayCount || 0) + delta;
        const newCount = Math.max(0, Math.round(rawNew * 10000) / 10000);

        const now = new Date();
        const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

        const newEvent: CounterEvent = {
            id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: Date.now(),
            timeStr,
            amount: delta,
            why: why ? why.trim() : undefined
        };

        return {
            ...rolled,
            ...(stepped.steps ? { steps: stepped.steps } : {}),
            todayCount: newCount,
            todayEvents: [newEvent, ...(rolled.todayEvents || [])]
        };
    });

    saveCounters(updated);
    return updated;
}

/** Clears only the carried-over amount from past periods; today's count is kept. */
export function clearCounterBacklog(counter: CounterItem, todayStr: string): CounterItem {
    return { ...rolloverCounterIfNeeded(counter, todayStr), backlog: 0 };
}

export function resetCounterDay(
    counters: CounterItem[],
    counterId: string
): CounterItem[] {
    const todayStr = todayYmd();
    const updated = counters.map(item => {
        if (item.id !== counterId) return item;
        const rolled = rolloverCounterIfNeeded(item, todayStr);
        return clearStepsIfReset({
            ...rolled,
            todayCount: 0,
            todayEvents: [
                {
                    id: `ev-reset-${Date.now()}`,
                    timestamp: Date.now(),
                    timeStr: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                    amount: -(rolled.todayCount || 0),
                    why: 'Manual reset'
                },
                ...(rolled.todayEvents || [])
            ]
        });
    });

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
 * Live Backlog = counter.backlog + currentPeriodTarget - todayCount.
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
export function calculateCounterStats(
    counter: CounterItem,
    dateStr: string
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

    const effectiveTarget = getTargetForDate(counter, dateStr);
    const todayCount = counter.todayCount || 0;

    let targetToday = effectiveTarget;
    let remainingToday = Math.max(0, Math.round((effectiveTarget - todayCount) * 10000) / 10000);
    let isMet = false;
    let percentage = 0;
    let weekTotal = todayCount;
    let dailyPace: number | undefined = undefined;

    let backlog = Math.round(((counter.backlog || 0) + (effectiveTarget - todayCount)) * 10000) / 10000;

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
        // Weekly cadence (starts Sunday = day 0)
        const [y = 2026, m = 1, d = 1] = dateStr.split('-').map(Number);
        const dayIdx = new Date(y, m - 1, d).getDay(); // 0 is Sunday, 6 is Saturday
        const daysRemaining = 7 - dayIdx; // includes today
        const neededForWeek = Math.max(0, effectiveTarget - todayCount);
        dailyPace = daysRemaining > 0 ? Math.ceil(neededForWeek / daysRemaining) : 0;

        targetToday = effectiveTarget;
        remainingToday = Math.max(0, Math.round((effectiveTarget - todayCount) * 10000) / 10000);

        backlog = Math.round(((counter.backlog || 0) + (effectiveTarget - todayCount)) * 10000) / 10000;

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

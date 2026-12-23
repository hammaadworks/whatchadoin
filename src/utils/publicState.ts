import type {WhatchadoinState} from '../types/schema.ts';
import type {Habit} from '../types/routine.ts';
import {publicMilestones, visibleIn} from './publicItems.ts';
import {publicQuotes} from './quotes.ts';

const pub = visibleIn(true);
const habitsPublic = (h: unknown) => {
    if (Array.isArray(h)) return (h as Habit[]).filter(pub);
    if (h && typeof h === 'object') {
        const g = h as {daily?: Habit[]; weekly?: Habit[]};
        return {...g, daily: (g.daily ?? []).filter(pub), weekly: (g.weekly ?? []).filter(pub)};
    }
    return h;
};

/**
 * The planner as Public Mode shows it (one rule: `isPublic`, utils/publicItems): private goals, habits, blocks, tasks,
 * counters, memos, coins rows, time entries, milestones and quotes (with the collections only they fill) are gone, and the AI settings and the goal rescan's
 * names are dropped. For reading only:
 * never save it (that would delete the private items).
 */
export function publicState(s: WhatchadoinState): WhatchadoinState {
    const onlyPublic = <T extends {isPublic?: unknown}>(list: T[] | undefined) => (list ?? []).filter(pub);
    return {
        ...s,
        routines: s.routines.map(r => ({
            ...r,
            habits: habitsPublic(r.habits) as typeof r.habits,
            routineGoals: onlyPublic(r.routineGoals),
            templates: (r.templates ?? []).map(t => ({...t, blocks: onlyPublic(t.blocks)})),
            habitBundles: (r.habitBundles ?? []).map(b => ({...b, items: onlyPublic(b.items)})).filter(b => b.items.length),
        })),
        goals: {life: onlyPublic(s.goals.life), money: onlyPublic(s.goals.money)},
        tasks: {...s.tasks, quick: onlyPublic(s.tasks.quick)},
        counters: onlyPublic(s.counters),
        plans: {
            ...s.plans,
            lifePlans: onlyPublic(s.plans.lifePlans),
            byRoutine: Object.fromEntries(Object.entries(s.plans.byRoutine ?? {}).map(([k, v]) => [k, onlyPublic(v)])),
        },
        coins: {...s.coins, entries: onlyPublic(s.coins.entries as Array<{isPublic?: unknown}>) as typeof s.coins.entries},
        timeLogs: onlyPublic(s.timeLogs as Array<{isPublic?: unknown}>) as typeof s.timeLogs,
        milestones: publicMilestones(s.milestones ?? {}, s.milestonesPublic),
        ...publicQuotes(s),
        settings: (({goalRescan: _rescanNames, ...rest}) => ({...rest, aiConfig: {activeProfileId: '', profiles: []} as unknown as typeof s.settings.aiConfig}))(s.settings),
    };
}

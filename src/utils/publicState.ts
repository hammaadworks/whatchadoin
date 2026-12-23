import type {WhatchadoinState} from '../types/schema.ts';
import type {Habit, Routine} from '../types/routine.ts';
import {publicMilestones, visibleIn} from './publicItems.ts';
import {publicQuotes} from './quotes.ts';
import {getEffectiveHabitBlocks} from '../utils.ts';

const pub = visibleIn(true);
const habitsPublic = (h: unknown) => {
    if (Array.isArray(h)) return (h as Habit[]).filter(pub);
    if (h && typeof h === 'object') {
        const g = h as {daily?: Habit[]; weekly?: Habit[]};
        return {...g, daily: (g.daily ?? []).filter(pub), weekly: (g.weekly ?? []).filter(pub)};
    }
    return h;
};

/** A per-day map (dailyLogs, lateDone, doneAt) with only the keys in `keep`; empty days go. */
function onlyKeys<T>(map: Record<string, Record<string, T>> | undefined, keep: Set<string>): Record<string, Record<string, T>> | undefined {
    if (!map) return map;
    const out: Record<string, Record<string, T>> = {};
    for (const [date, day] of Object.entries(map)) {
        const kept = Object.entries(day || {}).filter(([k]) => keep.has(k));
        if (kept.length) out[date] = Object.fromEntries(kept);
    }
    return out;
}

/**
 * The routine's day records for its public habits and their blocks' `instance_<id>` keys only (D150 review): public
 * top-level blocks, and every expanded block (bundle sub-blocks too, id `<bundleBlock>-<sub>`) of a public habit.
 */
function publicDayRecords(r: Routine, habits: unknown, blocks: Array<{id?: unknown}>): Pick<Routine, 'dailyLogs' | 'lateDone' | 'doneAt'> {
    const list = Array.isArray(habits) ? habits as Habit[] : [...((habits as {daily?: Habit[]})?.daily ?? []), ...((habits as {weekly?: Habit[]})?.weekly ?? [])];
    const ids = new Set(list.map(h => String(h.id)));
    const expanded = (r.templates ?? []).flatMap(t => getEffectiveHabitBlocks(t.blocks ?? []))
        .filter(b => b.id && b.habitId && ids.has(String(b.habitId))).map(b => `instance_${b.id}`);
    const keep = new Set([...ids, ...blocks.filter(b => b.id).map(b => `instance_${b.id}`), ...expanded]);
    return {dailyLogs: onlyKeys(r.dailyLogs, keep), lateDone: onlyKeys(r.lateDone, keep), doneAt: onlyKeys(r.doneAt, keep)};
}

/**
 * The planner as Public Mode shows it (one rule: `isPublic`, utils/publicItems): private goals, habits (and their ticks and tick times), blocks, tasks,
 * counters, memos, coins rows, time entries, milestones and quotes (with the collections only they fill) are gone, and the AI settings and the goal rescan's
 * names are dropped. For reading only:
 * never save it (that would delete the private items).
 */
export function publicState(s: WhatchadoinState): WhatchadoinState {
    const onlyPublic = <T extends {isPublic?: unknown}>(list: T[] | undefined) => (list ?? []).filter(pub);
    return {
        ...s,
        routines: s.routines.map(r => {
            const habits = habitsPublic(r.habits) as typeof r.habits;
            const templates = (r.templates ?? []).map(t => ({...t, blocks: onlyPublic(t.blocks)}));
            return {
                ...r,
                habits,
                ...publicDayRecords(r, habits, templates.flatMap(t => t.blocks)),
                routineGoals: onlyPublic(r.routineGoals),
                templates,
                habitBundles: (r.habitBundles ?? []).map(b => ({...b, items: onlyPublic(b.items)})).filter(b => b.items.length),
            };
        }),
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

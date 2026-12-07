/** Habit bundle tools, written once (Phase 4). App shape: bundle.items[].habitId (an old habitIds[] is read too). */
import { setHabitsDone } from '../utils/dailyGist.ts';
import { todayYmd } from '../utils/localDate.ts';
import { findByNameOrId } from '../utils/lookup.ts';
import { activeRoutine, withActiveRoutine, type SharedTool } from './common.ts';

export const bundleTools = {
    read_habit_bundles: (s) => {
        const bundles = activeRoutine(s).habitBundles || [];
        return { result: { totalBundles: bundles.length, habitBundles: bundles } };
    },

    /** Ticks (or unticks) every habit of a bundle for a day; flips when `completed` is not given. */
    toggle_habit_bundle: (s, i, ctx = {}) => {
        const active = activeRoutine(s);
        const date = i.date || ctx.today || todayYmd();
        const bundle = findByNameOrId(active.habitBundles || [], i.bundleId, i.name);
        if (!bundle) throw new Error(`Habit bundle '${i.bundleId || i.name}' not found.`);
        const legacy = (bundle as { habitIds?: unknown }).habitIds;
        const ids = [...new Set([...(bundle.items || []).map((x) => x?.habitId), ...(Array.isArray(legacy) ? legacy : [])].filter(Boolean).map(String))];
        if (!ids.length) throw new Error(`Habit bundle '${bundle.name}' has no habits.`);
        const done = ids.every((id) => Boolean((active.dailyLogs as Record<string, Record<string, unknown>> | undefined)?.[date]?.[id]));
        const completed = i.completed !== undefined ? Boolean(i.completed) : !done;
        const state = withActiveRoutine(s, (r) => setHabitsDone(r, date, ids, completed));
        return { state, result: { success: true, bundleName: bundle.name, habitsUpdated: ids.length, completed, date, message: `Habit bundle '${bundle.name}' marked ${completed ? 'completed' : 'incomplete'} for ${date} (${ids.length} habits).` } };
    }
} satisfies Record<string, SharedTool>;

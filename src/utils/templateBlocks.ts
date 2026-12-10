/**
 * Template blocks: slim at rest, full in memory (audit Phase 3.2). The file stores a habit's block as
 * `{id, habitId, startTime, duration}`; its name, colour and Public switch always come from the habit, so a rename or a
 * recolour changes one habit, never 230 block copies. The one loader (`loadState`) fills blocks on every load and every
 * update; every writer (file, localStorage, Gist, export, MCP) saves `storedState(state)`. Pure and node-safe.
 */
import type { GoalsState, WhatchadoinState } from '../types/schema.ts';
import type { Habit, HabitBundle, Routine, TemplateBlock, TemplateSubBlock } from '../types/routine.ts';
import { getGoalColor } from '../utils.ts';
import { normName } from './lookup.ts';
import { paintGoals, paintRoutine, slimAreas } from './lifeAreas.ts';

type Raw = Record<string, any>;
const habitsIn = (r: Routine): Habit[] => (Array.isArray(r.habits) ? r.habits : [...((r.habits as Raw)?.daily ?? []), ...((r.habits as Raw)?.weekly ?? [])]);

/** Empty fields every habit used to carry: dropped at rest, restored in memory so readers need no guards. */
const HABIT_DEFAULTS = { desc: '', color: '', routineGoalId: null, routineGoalIds: [], lifeGoalIds: [], moneyGoalIds: [] } as const;
const habitDefaults = () => ({ desc: '', color: '', routineGoalId: null, routineGoalIds: [], lifeGoalIds: [], moneyGoalIds: [] });
const isEmpty = (v: unknown) => v === '' || v === null || (Array.isArray(v) && v.length === 0);

/** The colour a habit shows (its own, else its first linked goal's), the same rule as the habit card. */
const habitColor = (h: Habit, r: Routine, goals: GoalsState) => getGoalColor(h, r.routineGoals, goals.life, goals.money)[0] || '';

function mapHabits(r: Routine, fn: (h: Habit) => Habit): Routine['habits'] {
    if (Array.isArray(r.habits)) return r.habits.map(fn);
    const o = (r.habits ?? {}) as Raw;
    return { ...o, ...(o.daily ? { daily: o.daily.map(fn) } : {}), ...(o.weekly ? { weekly: o.weekly.map(fn) } : {}) } as Routine['habits'];
}

/** Old builds wrote placeholders onto blocks (var(--text-strong) when unlinked, #3498db as the assistant default): never a choice. */
const isRealColor = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c) && c.toLowerCase() !== '#3498db';

/** The colour most of a habit's blocks showed; the habit's own colour wins a tie. */
function shownColor(xs: string[], own: string): string {
    const count = (c: string) => xs.filter((x) => x === c).length;
    return xs.reduce((best, c) => (count(c) > count(best) ? c : best), own);
}

/**
 * Files before 2026-12-07: blocks named their habit in `routineGoalId` (some held a routine goal id or only a matching
 * name) and carried copies of its name and colour. Point each at its habit by id, else by name; a habit whose blocks
 * showed another colour on My Day takes that colour, so nothing visible changes (his rule: colour stays editable).
 */
function migrateBlocks(r: Routine, goals: GoalsState): Routine {
    const habits = habitsIn(r);
    const byId = new Map(habits.map((h) => [h.id, h]));
    const findHabit = (b: Raw) => byId.get(String(b.routineGoalId)) ?? habits.find((h) => normName(h.name) === normName(b.name));
    const seen = new Map<string, string[]>();
    const templates = (r.templates ?? []).map((t) => ({
        ...t, blocks: (t.blocks ?? []).map((b) => {
            if (!('routineGoalId' in b) || 'habitId' in b) return b;
            const { routineGoalId: _old, ...rest } = b as Raw;
            const h = b.isBundle ? undefined : findHabit(b);
            if (!h) return rest as TemplateBlock;
            if (isRealColor(b.color)) seen.set(h.id, [...(seen.get(h.id) ?? []), b.color!]);
            return { ...rest, habitId: h.id } as TemplateBlock;
        })
    }));
    if (!seen.size) return { ...r, templates };
    const recolored = mapHabits(r, (h) => {
        const own = habitColor(h, r, goals);
        const shown = seen.has(h.id) ? shownColor(seen.get(h.id)!, own) : own;
        return shown !== own ? { ...h, color: shown } : h;
    });
    return { ...r, templates, habits: recolored };
}

/** In memory: every block carries its habit's (or bundle's) name, colour and Public switch; habits carry their defaults. */
export function fillRoutine(routine: Routine, goals: GoalsState): Routine {
    const r0 = migrateBlocks(routine, goals);
    const r = { ...r0, habits: mapHabits(r0, (h) => ({ ...habitDefaults(), ...h }) as Habit) };
    const byId = new Map(habitsIn(r).map((h) => [h.id, h]));
    const bundles = new Map((r.habitBundles ?? []).map((b: HabitBundle) => [b.id, b]));
    const fromHabit = <B extends { habitId?: string; name?: string; color?: string }>(b: B): B => {
        const h = b.habitId ? byId.get(b.habitId) : undefined;
        if (!h) return { ...b, name: b.name || 'Removed habit' };
        return { ...b, name: h.name, color: habitColor(h, r, goals) || b.color, isPublic: !!h.isPublic };
    };
    const templates = (r.templates ?? []).map((t) => ({
        ...t, blocks: (t.blocks ?? []).map((b) => {
            if (!b.isBundle) return fromHabit(b);
            const bu = b.bundleId ? bundles.get(b.bundleId) : undefined;
            return { ...b, ...(bu ? { name: bu.name, color: bu.color || b.color } : {}), subBlocks: (b.subBlocks ?? []).map(fromHabit) };
        })
    }));
    return { ...r, templates };
}

const omit = <T extends Raw>(o: T, keys: readonly string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k))) as T;

/** At rest: blocks keep only what the habit cannot tell (id, habitId, times); habits drop empty defaults. */
export function slimRoutine(r: Routine): Routine {
    const ids = new Set(habitsIn(r).map((h) => h.id));
    const bundles = new Map((r.habitBundles ?? []).map((b: HabitBundle) => [b.id, b]));
    const slimSub = (s: TemplateSubBlock) => (ids.has(s.habitId) ? omit(s, ['name', 'color', 'isPublic']) : s);
    const templates = (r.templates ?? []).map((t) => ({
        ...t, blocks: (t.blocks ?? []).map((b) => {
            const bu = b.isBundle && b.bundleId ? bundles.get(b.bundleId) : undefined;
            // a bundle with no colour of its own: the block keeps the colour it was given (MyDay picks one on drop)
            if (b.isBundle) return { ...(bu ? omit(b, bu.color ? ['name', 'color'] : ['name']) : b), subBlocks: (b.subBlocks ?? []).map(slimSub) };
            return b.habitId && ids.has(b.habitId) ? omit(b, ['name', 'color', 'isPublic']) : b;
        })
    }));
    const habits = mapHabits(r, (h) => Object.fromEntries(Object.entries(h).filter(([k, v]) => !(k in HABIT_DEFAULTS && isEmpty(v)))) as Habit);
    return { ...r, templates, habits };
}

/** What every writer saves. */
export const storedState = (s: WhatchadoinState): WhatchadoinState => { const a = slimAreas(s); return { ...a, routines: a.routines.map(slimRoutine) }; };

/** In memory after any edit: area colours, then blocks from their habits (the loader does the same on load). */
export function fillState(s: WhatchadoinState): WhatchadoinState {
    const goals = paintGoals(s.goals, s.settings.lifeAreas);
    return { ...s, goals, routines: s.routines.map((r) => fillRoutine(paintRoutine(r, s.settings.lifeAreas), goals)) };
}

/**
 * A deleted habit leaves no blocks or bundle items behind (one rule for the app and the MCP; 2026-12-10 the MCP's
 * delete_habit left a ghost "2 Sunnah Maghrib" block). Bundle blocks drop the habit and re-pack; an empty one goes.
 */
export function withoutHabit<R extends Pick<Routine, 'templates' | 'habitBundles'>>(r: R, id: string): Pick<Routine, 'templates' | 'habitBundles'> {
    const templates = (r.templates || []).map(t => ({
        ...t,
        blocks: (t.blocks || []).map((b: any) => {
            if (b.isBundle && Array.isArray(b.subBlocks)) {
                let offset = 0;
                const subBlocks = b.subBlocks.filter((sub: any) => sub.habitId !== id)
                    .map((sub: any) => { const out = { ...sub, startTimeOffset: offset }; offset += sub.duration || 0; return out; });
                return subBlocks.length ? { ...b, subBlocks, duration: offset } : null;
            }
            return b.habitId === id ? null : b;
        }).filter(Boolean)
    }));
    const habitBundles = (r.habitBundles || []).map(b => ({ ...b, items: (b.items || []).filter(i => i.habitId !== id) })).filter(b => b.items.length > 0);
    return { templates, habitBundles };
}

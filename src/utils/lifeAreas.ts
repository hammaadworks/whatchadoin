/**
 * Life Areas (audit Phase 3b, D83): the user's own areas of life, each a name and any colour. Habits and goals may sit
 * in an area (`areaId`); then they show the area's colour. Rule: area › own colour › Auto (linked goal).
 * Like template blocks, the area colour is filled in memory by the one loader and every update, and dropped at rest,
 * so recolouring an area recolours everything in it with no copy code. Pure and node-safe.
 */
import type { GoalsState, WhatchadoinState } from '../types/schema.ts';
import type { Routine } from '../types/routine.ts';

export interface LifeArea { id: string; name: string; color: string }

/** Suggested areas, added only when the user asks (Settings button or the assistant); all editable. */
export const STARTER_AREAS: LifeArea[] = [
    { id: 'area-faith', name: 'Faith', color: '#8AC926' },
    { id: 'area-health', name: 'Health', color: '#FF595E' },
    { id: 'area-work', name: 'Work', color: '#1982C4' },
    { id: 'area-learning', name: 'Learning', color: '#6A4C93' },
    { id: 'area-family', name: 'Family', color: '#F15BB5' },
    { id: 'area-money', name: 'Money', color: '#FFCA3A' },
    { id: 'area-rest', name: 'Rest', color: '#808080' }
];

export const isHexColor = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

/** Keeps `{id, name, #RRGGBB}` entries with a unique id and a name; anything else is dropped. */
export function sanitizeAreas(v: unknown): LifeArea[] {
    if (!Array.isArray(v)) return [];
    const seen = new Set<string>();
    return v.flatMap((a) => {
        if (!a || typeof a !== 'object') return [];
        const { id, name, color } = a as Record<string, unknown>;
        if (typeof id !== 'string' || !id || seen.has(id) || typeof name !== 'string' || !name.trim() || !isHexColor(color)) return [];
        seen.add(id);
        return [{ id, name: name.trim(), color: color.toUpperCase() }];
    });
}

export type AreaItem = { color?: string | null; areaId?: string; [k: string]: unknown };
type Item = AreaItem;
type Byid = Map<string, LifeArea>;

/**
 * In memory: an item in a known area takes its colour; an id the list does not have is dropped (the area was deleted).
 * With no list at all (null: never loaded, e.g. an older reader dropped it) links are kept, never lost.
 */
function paint<T extends Item>(item: T, areas: Byid | null): T {
    if (item.areaId === undefined || !areas) return item;
    const a = areas.get(item.areaId);
    if (a) return item.color === a.color ? item : { ...item, color: a.color };
    const { areaId: _gone, ...rest } = item;
    return rest as T;
}

/** At rest: an item in a known area stores only its areaId. */
function slim<T extends Item>(item: T, areas: Byid): T {
    if (!item.areaId || !areas.has(item.areaId)) return item;
    const { color: _filled, ...rest } = item;
    return rest as T;
}

/** Applies `fn` to a routine's habits (list or daily/weekly) and routine goals. */
export function eachItem(routine: Routine, fn: <T extends Item>(x: T) => T): Routine {
    const h = routine.habits as unknown;
    const habits = Array.isArray(h) ? h.map(fn)
        : h && typeof h === 'object' ? Object.fromEntries(Object.entries(h).map(([k, v]) => [k, Array.isArray(v) ? v.map(fn) : v])) : h;
    return { ...routine, habits: habits as Routine['habits'], ...(routine.routineGoals ? { routineGoals: routine.routineGoals.map(fn) } : {}) };
}

const byId = (areas: LifeArea[] | undefined): Byid => new Map((areas ?? []).map((a) => [a.id, a]));
/** null when no list exists (links are then kept as they are). */
const listOrNull = (areas: LifeArea[] | undefined): Byid | null => (Array.isArray(areas) ? byId(areas) : null);

export const paintRoutine = (r: Routine, areas: LifeArea[] | undefined) => { const m = listOrNull(areas); return eachItem(r, (x) => paint(x, m)); };
export const paintGoals = (g: GoalsState, areas: LifeArea[] | undefined): GoalsState => {
    const m = listOrNull(areas);
    return { ...g, life: g.life.map((x) => paint(x, m)), money: g.money.map((x) => paint(x, m)) };
};

/** What every writer saves (with the slim blocks, see templateBlocks.storedState). */
export function slimAreas(s: WhatchadoinState): WhatchadoinState {
    const m = byId(s.settings.lifeAreas);
    if (!m.size) return s;
    const f = <T extends Item>(x: T) => slim(x, m);
    return { ...s, routines: s.routines.map((r) => eachItem(r, f)), goals: { ...s.goals, life: s.goals.life.map(f), money: s.goals.money.map(f) } };
}

/**
 * Life Area tools, written once (Phase 4 pattern): pure `(state, inputs, ctx) => {state?, result}`, run by the MCP server
 * and the in-app assistant/WebMCP. The state they return is filled by the loader / updateState (area colours applied).
 */
import type { WhatchadoinState } from '../types/schema.ts';
import { habitsOf } from '../utils/dailyGist.ts';
import { findByNameOrId } from '../utils/lookup.ts';
import { eachItem, isHexColor, STARTER_AREAS, type AreaItem, type LifeArea } from '../utils/lifeAreas.ts';
import type { ToolCtx, ToolOut } from './timelog.ts';

type Item = AreaItem & { id: string; name?: string };
type Inputs = Record<string, unknown>;

const areasOf = (s: WhatchadoinState): LifeArea[] => s.settings.lifeAreas ?? [];
const activeOf = (s: WhatchadoinState) => s.routines.find((r) => r.id === s.activeRoutineId) ?? s.routines[0];

/** An area by id or name, or a clear error. */
export function areaRef(s: WhatchadoinState, ref: unknown): LifeArea {
    const a = findByNameOrId(areasOf(s), ref, ref);
    if (!a) throw new Error(`No life area "${String(ref)}". read_life_areas lists them.`);
    return a;
}

/** `area` input on add/edit habit or goal: '' or null = Auto/own colour (no area), else the area's id. */
export function areaField(s: WhatchadoinState, ref: unknown): { areaId?: string } {
    return ref === '' || ref === null ? { areaId: undefined } : { areaId: areaRef(s, ref).id };
}

/** Applies `fn` to the habits and routine goals of the given routines (default: active) and every life and money goal. */
function mapItems(s: WhatchadoinState, fn: (x: Item) => Item, routineIds = [activeOf(s)?.id]): WhatchadoinState {
    const f = fn as <T extends AreaItem>(x: T) => T;
    return { ...s, routines: s.routines.map((r) => (routineIds.includes(r.id) ? eachItem(r, f) : r)), goals: { life: s.goals.life.map(f), money: s.goals.money.map(f) } };
}

const allItems = (s: WhatchadoinState, routines = [activeOf(s)]): Item[] =>
    [...routines.flatMap((r) => [...habitsOf(r), ...(r?.routineGoals ?? [])]), ...s.goals.life, ...s.goals.money] as Item[];

function withoutKey<T extends Item>(x: T, k: 'areaId' | 'color'): T { const { [k]: _gone, ...rest } = x; return rest as T; }

export const lifeAreaTools: Record<'read_life_areas' | 'set_life_area' | 'delete_life_area' | 'add_suggested_life_areas', (s: WhatchadoinState, inputs: Inputs, ctx?: ToolCtx) => ToolOut> = {
    read_life_areas(s) {
        const items = allItems(s);
        const habits = new Set(habitsOf(activeOf(s)).map((h) => h.id));
        const areas = areasOf(s).map((a) => {
            const inArea = items.filter((x) => x.areaId === a.id);
            return { ...a, habits: inArea.filter((x) => habits.has(x.id)).length, goals: inArea.filter((x) => !habits.has(x.id)).length };
        });
        return { result: { areas, message: areas.length ? `${areas.length} life areas.` : 'No life areas yet. Ask the user which areas of life they want to track and add them with set_life_area, or offer the suggested set (add_suggested_life_areas).' } };
    },

    /** Adds an area (new name + colour), or renames/recolours one (by id or name); `assign` puts habits/goals in it. */
    set_life_area(s, i, ctx = {}) {
        const color = i.color === undefined ? undefined : String(i.color).toUpperCase();
        if (color !== undefined && !isHexColor(color)) throw new Error('Give the colour like #FFCA3A.');
        const found = findByNameOrId(areasOf(s), i.id ?? i.name, i.id ?? i.name);
        if (!found && i.id) throw new Error(`No life area "${i.id}".`);
        if (!found && !color) throw new Error('A new life area needs a colour (like #FFCA3A).');
        const name = String(i.newName ?? i.name ?? found?.name ?? '').trim();
        if (!name) throw new Error('A life area needs a name.');
        if (areasOf(s).some((a) => a.id !== found?.id && a.name.toLowerCase() === name.toLowerCase())) throw new Error(`A life area "${name}" already exists.`);
        const area: LifeArea = { id: found?.id ?? ctx.newId?.() ?? `area-${Date.now().toString(36)}`, name, color: color ?? found!.color };
        const lifeAreas = found ? areasOf(s).map((a) => (a.id === found.id ? area : a)) : [...areasOf(s), area];
        let next: WhatchadoinState = { ...s, settings: { ...s.settings, lifeAreas } };
        const refs: unknown[] = Array.isArray(i.assign) ? i.assign : i.assign ? [i.assign] : [];
        const ids = new Set(refs.map((ref) => {
            const x = findByNameOrId(allItems(s), ref, ref);
            if (!x) throw new Error(`No habit or goal "${String(ref)}" in the active routine or your goals.`);
            return x.id;
        }));
        if (ids.size) next = mapItems(next, (x) => (ids.has(x.id) ? { ...withoutKey(x, 'color'), areaId: area.id } : x));
        const verb = found ? 'Updated' : 'Added';
        return { state: next, result: { success: true, area, message: `${verb} ${area.name} (${area.color})${ids.size ? `; ${ids.size} items now in it` : ''}.` } };
    },

    /** The suggested set (Faith, Health, Work, Learning, Family, Money, Rest), skipping any name the user already has. */
    add_suggested_life_areas(s) {
        const have = new Set(areasOf(s).flatMap((a) => [a.name.toLowerCase(), a.id]));
        const added = STARTER_AREAS.filter((a) => !have.has(a.name.toLowerCase()) && !have.has(a.id)).map((a) => ({ ...a }));
        return { state: { ...s, settings: { ...s.settings, lifeAreas: [...areasOf(s), ...added] } }, result: { success: true, added: added.map((a) => a.name), message: added.length ? `Added ${added.map((a) => a.name).join(', ')}.` : 'All suggested areas are already there.' } };
    },

    /** Removes an area; its habits and goals keep its colour as their own, so nothing on screen changes. */
    delete_life_area(s, i) {
        const area = areaRef(s, i.id ?? i.name);
        let next: WhatchadoinState = { ...s, settings: { ...s.settings, lifeAreas: areasOf(s).filter((a) => a.id !== area.id) } };
        next = mapItems(next, (x) => (x.areaId === area.id ? { ...withoutKey(x, 'areaId'), color: area.color } : x), s.routines.map((r) => r.id));
        return { state: next, result: { success: true, message: `Deleted ${area.name}; its habits and goals keep the colour.` } };
    }
};

/**
 * The colour choice on add/edit habit or goal, one rule for every tool and form: `area` (name or id) puts the item in
 * an area; `area: ''` or `color: ''` = Auto (no area, no colour of its own); a `color` (#RRGGBB) without `area` is the
 * item's own colour and leaves any area. Mutates `item` (the handlers edit in place) and returns it.
 */
export function applyColourChoice<T extends AreaItem>(s: WhatchadoinState, item: T, inputs: Inputs): T {
    const auto = () => { delete item.areaId; delete item.color; };
    if (inputs.area !== undefined) {
        const { areaId } = areaField(s, inputs.area);
        if (areaId) { item.areaId = areaId; delete item.color; } else auto();
    } else if (inputs.color === '' || inputs.color === null) {
        auto();
    } else if (inputs.color !== undefined) {
        const color = String(inputs.color).toUpperCase();
        if (!isHexColor(color)) throw new Error('Give the colour like #FFCA3A.');
        item.color = color;
        delete item.areaId;
    }
    return item;
}

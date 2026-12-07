/**
 * Goal tools, written once (Phase 4; the MCP's handlers were the reference). Three lists: life and money goals at the
 * top, routine goals in the active routine. Colour by the one rule (lifeAreas.applyColourChoice); a goal's note link
 * is a vault-relative .md path that never leaves the vault.
 */
import type { WhatchadoinState } from '../types/schema.ts';
import type { RoutineGoal } from '../types/routine.ts';
import { activeRoutine, deduped, findExisting, newId, normName, nowIso, pickName, withActiveRoutine, type Inputs, type SharedTool, type ToolCtx } from './common.ts';
import { applyColourChoice } from './lifeAreas.ts';

type Category = 'routine' | 'life' | 'money';
type AnyGoal = { id: string; name: string; completed?: boolean; completedAt?: string; [k: string]: unknown };

/** A goal's linked note: a vault-relative Markdown path ('' clears, null = not given). Refuses anything that could leave the vault. */
export function cleanNoteLink(v: unknown): string | null {
    if (v === undefined || v === null) return null;
    const p = String(v).trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (p === '') return '';
    if (!/\.md$/i.test(p) || p.split('/').some((seg) => seg === '..' || seg === '.')) throw new Error("noteLink must be a vault-relative path to a .md note, e.g. 'wiki/goals/Hajj.md'.");
    return p;
}

const listOf = (s: WhatchadoinState, c: Category): AnyGoal[] =>
    (c === 'routine' ? activeRoutine(s).routineGoals ?? [] : c === 'life' ? s.goals.life : s.goals.money) as AnyGoal[];

function withList(s: WhatchadoinState, c: Category, list: AnyGoal[]): WhatchadoinState {
    if (c === 'routine') return withActiveRoutine(s, { routineGoals: list as RoutineGoal[] });
    return { ...s, goals: { ...s.goals, [c]: list } };
}

/** The fields every new goal starts with; the colour follows the one rule. */
function newGoal(s: WhatchadoinState, i: Inputs, ctx: ToolCtx, name: string, extra: Record<string, unknown>): AnyGoal {
    const link = cleanNoteLink(i.noteLink);
    const goal: AnyGoal = { id: newId(i, ctx), name, desc: i.desc || '', ...(link ? { noteLink: link } : {}), ...extra, isPublic: Boolean(i.isPublic), completed: false, createdAt: nowIso(ctx) };
    return applyColourChoice(s, goal, i);
}

/** add_<category>_goal: an open goal with the same name in that list is returned instead of a second one. */
function addGoal(c: Category, extra: (i: Inputs) => Record<string, unknown>, message: (g: AnyGoal, s: WhatchadoinState) => string, required = (i: Inputs) => !!pickName(i)): SharedTool {
    return (s, i, ctx = {}) => {
        const name = pickName(i);
        if (!required(i)) throw new Error(c === 'money' ? 'name and cost are required.' : `${c === 'life' ? 'Life' : 'Routine'} goal name is required.`);
        const list = listOf(s, c);
        const existing = findExisting(list, i, (g) => normName(g.name), normName(name), (g) => !g.completed);
        if (existing) return { result: deduped('goal', existing.name, existing) };
        const goal = newGoal(s, i, ctx, name, extra(i));
        return { state: withList(s, c, [...list, goal]), result: { success: true, goal, message: message(goal, s) } };
    };
}

type Hit = { category: Category; goal: AnyGoal };

/** A goal across routine, life and money goals (the optional `type` narrows); by id, then exact name, then part of it. */
function goalRef(s: WhatchadoinState, i: Inputs): Hit {
    const type = String(i.type || 'any').toLowerCase();
    const cats = (['routine', 'life', 'money'] as Category[]).filter((c) => type === 'any' || type === c);
    const q = normName(i.name ?? i.text);
    const tests: Array<(g: AnyGoal) => boolean> = [
        ...(i.goalId ? [(g: AnyGoal) => g.id === i.goalId] : []),
        ...(q ? [(g: AnyGoal) => normName(g.name) === q, (g: AnyGoal) => normName(g.name).includes(q)] : [])
    ];
    for (const test of tests) for (const category of cats) {
        const goal = listOf(s, category).find(test);
        if (goal) return { category, goal };
    }
    throw new Error(`Goal '${i.goalId || i.name || i.text}' not found.`);
}

const replaceGoal = (s: WhatchadoinState, h: Hit, next: AnyGoal | null) =>
    withList(s, h.category, next ? listOf(s, h.category).map((g) => (g === h.goal ? next : g)) : listOf(s, h.category).filter((g) => g !== h.goal));

export const goalTools = {
    add_life_goal: addGoal('life', (i) => ({ cost: i.cost ? Number(i.cost) : 0, type: 'life' }), (g) => `Added life goal '${g.name}'.`),
    add_routine_goal: addGoal('routine', (i) => ({ duration: i.duration || '30 min', lifeGoalId: i.linkedLifeGoalId || i.lifeGoalId || null, ...(i.cost !== undefined ? { cost: Number(i.cost) || 0 } : {}), type: 'routine' }),
        (g, s) => `Added routine goal '${g.name}' to routine '${activeRoutine(s).name}'.`),
    add_money_goal: addGoal('money', (i) => ({ cost: Number(i.cost) || 0, color: i.color || '#8AC926', type: 'money' }), (g) => `Added money goal '${g.name}' with target ${g.cost}.`,
        (i) => !!pickName(i) && i.cost !== undefined),

    toggle_goal: (s, i, ctx = {}) => {
        const hit = goalRef(s, i);
        const completed = i.completed !== undefined ? Boolean(i.completed) : !hit.goal.completed;
        const { completedAt: _old, ...rest } = hit.goal;
        const goal: AnyGoal = completed ? { ...rest, completed, completedAt: hit.goal.completedAt || nowIso(ctx) } : { ...rest, completed };
        return { state: replaceGoal(s, hit, goal), result: { success: true, category: hit.category, goal, message: `Marked ${hit.category} goal '${goal.name}' as ${completed ? 'completed' : 'incomplete'}.` } };
    },

    edit_goal: (s, i) => {
        const hit = goalRef(s, i);
        const goal: AnyGoal = { ...hit.goal };
        if (i.newName) goal.name = String(i.newName).trim();
        if (i.desc !== undefined) goal.desc = i.desc;
        if (i.cost !== undefined) goal.cost = Number(i.cost);
        applyColourChoice(s, goal, i);
        if (i.isPublic !== undefined) goal.isPublic = Boolean(i.isPublic);
        const link = cleanNoteLink(i.noteLink);
        if (link === '') delete goal.noteLink; else if (link) goal.noteLink = link;
        return { state: replaceGoal(s, hit, goal), result: { success: true, category: hit.category, goal, message: `Updated ${hit.category} goal '${goal.name}'.` } };
    },

    delete_goal: (s, i) => {
        const hit = goalRef(s, i);
        return { state: replaceGoal(s, hit, null), result: { success: true, category: hit.category, goal: hit.goal, message: `Deleted ${hit.category} goal '${hit.goal.name}'.` } };
    }
} satisfies Record<string, SharedTool>;

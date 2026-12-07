/**
 * The one gate every writer of the data file uses (plugin, dev server, MCP): a partial, truncated or foreign payload
 * must never replace the planner. Pure, no imports, so all three can load it.
 */

/** Why `s` is not a whole planner state, or null when it is. */
export function stateProblem(s: unknown): string | null {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return 'not an object';
    const o = s as Record<string, any>;
    if (typeof o.revision !== 'number') return 'revision missing';
    if (!Array.isArray(o.routines) || o.routines.length === 0) return 'routines missing or empty';
    if (typeof o.activeRoutineId !== 'string') return 'activeRoutineId missing';
    // memos are saved under 'plans' until the key rename (tasks/open/2026-12-02_memo-state-key-rename.md); either is whole
    for (const [k, v] of [['memos', o.plans ?? o.memos], ['goals', o.goals], ['tasks', o.tasks], ['coins', o.coins], ['settings', o.settings]] as const) {
        if (!v || typeof v !== 'object') return `${k} missing`;
    }
    if (!Array.isArray(o.goals.life) || !Array.isArray(o.goals.money)) return 'goals.life/money not arrays';
    if (!Array.isArray(o.tasks.quick)) return 'tasks.quick not an array';
    if (!Array.isArray(o.counters)) return 'counters not an array';
    return null;
}

/** The same check for raw JSON text (what the plugin is handed). */
export function stateJsonProblem(json: unknown): string | null {
    if (typeof json !== 'string') return 'not text';
    try {
        return stateProblem(JSON.parse(json));
    } catch {
        return 'not valid JSON';
    }
}

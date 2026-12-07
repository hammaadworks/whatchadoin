/**
 * One way to find a thing by id or name, shared by the in-app assistant (useWebMCPIntegration) and the MCP server:
 * id first, then an exact (normalised) name, then a name that contains the query. So "Read" never hits "Quran reading" when "Read" exists.
 */
export function normName(v: unknown): string {
    return String(v ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function findByNameOrId<T extends Record<string, any>>(items: T[] | null | undefined, id: unknown, name: unknown, nameKey = 'name'): T | undefined {
    const list = Array.isArray(items) ? items : [];
    if (id) {
        const byId = list.find(i => i?.id === id);
        if (byId) return byId;
    }
    const q = normName(name);
    if (!q) return undefined;
    return list.find(i => normName(i?.[nameKey]) === q) || list.find(i => normName(i?.[nameKey]).includes(q));
}

export function indexByNameOrId<T extends Record<string, any>>(items: T[] | null | undefined, id: unknown, name: unknown, nameKey = 'name'): number {
    const hit = findByNameOrId(items, id, name, nameKey);
    return hit ? (items as T[]).indexOf(hit) : -1;
}

/** A renamed habit's schedule blocks follow its new name and colour (matched by habit id, or by the old name for name-only blocks). */
export function renameHabitBlocks<B extends { name?: string; routineGoalId?: unknown; color?: string }, T extends { blocks?: B[] }>(
    templates: T[] | undefined, habit: { id: string; name: string; color?: string }, oldName: string
): T[] {
    const old = normName(oldName);
    return (templates || []).map(t => ({
        ...t,
        blocks: (t.blocks || []).map(b => String(b.routineGoalId) === habit.id || normName(b.name) === old
            ? { ...b, name: habit.name, routineGoalId: habit.id, ...(habit.color ? { color: habit.color } : {}) }
            : b)
    }));
}

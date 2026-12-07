/**
 * "Clear completed" with Undo, safe while the list changes: both steps take the list as it is when they run
 * (a captured list dropped items added while the confirm dialog was open, and Undo dropped items added after).
 */
export function clearDone<T extends { id: string; completed?: boolean }>(prev: T[]): { next: T[]; removed: T[] } {
    return { next: prev.filter(x => !x.completed), removed: prev.filter(x => x.completed) };
}

/** Undo for clearDone: puts `removed` back in their old places, keeping everything in `prev`. */
export function restoreRemoved<T extends { id: string }>(prev: T[], removed: T[], before: T[]): T[] {
    const back = new Map(removed.map(x => [x.id, x]));
    const now = new Map(prev.map(x => [x.id, x]));
    const ordered = before.filter(x => back.has(x.id) || now.has(x.id)).map(x => now.get(x.id) ?? back.get(x.id)!);
    return [...ordered, ...prev.filter(x => !before.some(b => b.id === x.id))];
}

/**
 * Undo for whatchadoin_ai writes (chat and Talk): the change a tool made is recorded as a list of leaf changes, and Undo
 * puts back only those leaves, so a later edit elsewhere in the planner is never overwritten. A leaf that changed again
 * since is left alone and counted as a conflict. Arrays of `{id}` objects are matched by id; other arrays are leaves.
 */

export interface StateChange {
    /** Object keys; `#<id>` picks the element with that id in an array. */
    path: string[];
    from: unknown;
    to: unknown;
    /** Where an added or removed array element sat, so Undo puts it back in place. */
    index?: number;
}

/** Bookkeeping fields the store stamps on every save: never part of a tool's change. */
const STAMPS = new Set(['updatedAt', 'revision', 'lineage']);
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const isIdArray = (v: unknown): v is Array<Obj & {id: string}> => Array.isArray(v) && v.every(x => isObj(x) && typeof x.id === 'string');

export function deepEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
    if (isObj(a) && isObj(b)) {
        const ka = Object.keys(a).filter(k => a[k] !== undefined), kb = Object.keys(b).filter(k => b[k] !== undefined);
        return ka.length === kb.length && ka.every(k => deepEqual(a[k], b[k]));
    }
    return false;
}

/** The leaf changes that turn `before` into `after`. */
export function diffState(before: unknown, after: unknown, path: string[] = [], out: StateChange[] = []): StateChange[] {
    if (before === after) return out;
    if (isObj(before) && isObj(after)) {
        for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
            if (path.length === 0 && STAMPS.has(k)) continue;
            diffState(before[k], after[k], [...path, k], out);
        }
        return out;
    }
    if (isIdArray(before) && isIdArray(after) && sameOrder(before, after)) {
        const a = new Map(before.map((x, i) => [x.id, i])), b = new Map(after.map((x, i) => [x.id, i]));
        for (const id of new Set([...a.keys(), ...b.keys()])) {
            const ia = a.get(id), ib = b.get(id), p = [...path, `#${id}`];
            if (ia === undefined) out.push({path: p, from: undefined, to: after[ib!], index: ib});
            else if (ib === undefined) out.push({path: p, from: before[ia], to: undefined, index: ia});
            else diffState(before[ia], after[ib], p, out);
        }
        return out;
    }
    if (!deepEqual(before, after)) out.push({path, from: before, to: after});
    return out;
}

/** The ids both arrays share sit in the same order (a reorder is recorded as one leaf: the whole array). */
function sameOrder(a: Array<{id: string}>, b: Array<{id: string}>): boolean {
    const inB = new Set(b.map(x => x.id)), inA = new Set(a.map(x => x.id));
    const sa = a.filter(x => inB.has(x.id)).map(x => x.id), sb = b.filter(x => inA.has(x.id)).map(x => x.id);
    return sa.every((id, i) => id === sb[i]);
}

/** `state` with every change put back where nothing changed it since; `conflicts` counts the leaves left alone. */
export function revertChanges<T>(state: T, changes: StateChange[]): {state: T; conflicts: number} {
    let conflicts = 0;
    const put = (node: unknown, c: StateChange, depth: number): unknown => {
        if (depth === c.path.length) {
            if (!deepEqual(node, c.to)) { conflicts++; return node; }
            return c.from;
        }
        const seg = c.path[depth]!;
        if (seg.startsWith('#') && Array.isArray(node)) {
            const id = seg.slice(1), i = node.findIndex(x => isObj(x) && x.id === id);
            const last = depth === c.path.length - 1;
            if (last) {
                if (!deepEqual(i >= 0 ? node[i] : undefined, c.to)) { conflicts++; return node; }
                const next = node.slice();
                if (c.from === undefined) next.splice(i, 1);
                else if (i < 0) next.splice(Math.min(c.index ?? next.length, next.length), 0, c.from);
                else next[i] = c.from;
                return next;
            }
            if (i < 0) { conflicts++; return node; }
            const next = node.slice();
            next[i] = put(node[i], c, depth + 1);
            return next;
        }
        if (!isObj(node)) { conflicts++; return node; }
        const value = put(node[seg], c, depth + 1);
        if (value === node[seg]) return node;
        const next: Obj = {...node};
        if (value === undefined) delete next[seg]; else next[seg] = value;
        return next;
    };
    // removed array elements go back last, lowest index first, so two removed side by side return in their order
    const putBack = (c: StateChange) => c.to === undefined && c.from !== undefined && c.index !== undefined;
    const ordered = [...[...changes].reverse().filter(c => !putBack(c)), ...changes.filter(putBack).sort((a, b) => a.index! - b.index!)];
    let out: unknown = state;
    for (const c of ordered) out = put(out, c, 0);
    return {state: out as T, conflicts};
}

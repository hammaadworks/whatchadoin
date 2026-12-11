/**
 * Helpers every shared tool uses (moved from mcp-server/handlers.ts, Phase 4). Pure and node-safe.
 * Idempotency rule for every add_* / create_* tool: a `clientId` names the item (created with that id if absent);
 * otherwise an item in the same scope with the same normalized name is the match (skipped with `allowDuplicate: true`).
 * A match is returned unchanged with `deduped: true`; nothing is written.
 */
import type { WhatchadoinState } from '../types/schema.ts';
import type { Routine } from '../types/routine.ts';
import { normName } from '../utils/lookup.ts';

export type Inputs = Record<string, any>;

export interface ToolCtx {
    today?: string; newId?: () => string; now?: Date;
    /** In the app: the template this device shows for a routine (utils/viewTemplate). The MCP has no screen, so none. */
    viewTemplateOf?: (routineId: string) => string | undefined;
}
/** What every shared tool answers: a plain message plus the fields of that tool (entry, totals, timer, area...). */
export interface ToolResult { success?: boolean; message?: string; warnings?: string[]; [field: string]: unknown }
export interface ToolOut { state?: WhatchadoinState; result: ToolResult }

/** A shared tool: reads the state and inputs, returns the new state (absent = nothing changed) and the answer. */
export type SharedTool = (s: WhatchadoinState, inputs: Inputs, ctx?: ToolCtx) => ToolOut;

/** `name` is canonical (the app's field); `text` and `title` are accepted as input aliases. */
export function pickName(inputs: Inputs): string {
    const v = inputs?.name ?? inputs?.text ?? inputs?.title;
    return typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim();
}

export function clientIdOf(inputs: Inputs): string | null {
    const raw = inputs?.clientId;
    if (raw === undefined || raw === null || raw === '') return null;
    const id = String(raw).trim();
    if (!id || id.length > 128) throw new Error('clientId must be a non-empty string of at most 128 characters.');
    return id;
}

/** The new item's id: its clientId, else ctx.newId (tests), else a random UUID. */
export const newId = (inputs: Inputs, ctx: ToolCtx = {}): string => clientIdOf(inputs) || ctx.newId?.() || crypto.randomUUID();

export function findExisting<T extends { id?: string }>(items: T[], inputs: Inputs, keyOf: (item: T) => string, newKey: string, consider: (item: T) => boolean = () => true): T | null {
    const cid = clientIdOf(inputs);
    if (cid) return items.find((i) => i && i.id === cid) || null;
    if (inputs?.allowDuplicate === true || !newKey) return null;
    return items.find((i) => i && consider(i) && keyOf(i) === newKey) || null;
}

export function deduped(kind: string, label: string, item: unknown, extra: Record<string, unknown> = {}) {
    return { success: true, deduped: true, [kind]: item, ...extra, message: `${kind[0]!.toUpperCase()}${kind.slice(1)} '${label}' already exists; nothing added (idempotent).` };
}

export const nowIso = (ctx: ToolCtx = {}) => (ctx.now ?? new Date()).toISOString();

export function activeRoutine(s: WhatchadoinState): Routine {
    const r = s.routines.find((x) => x.id === s.activeRoutineId) ?? s.routines[0];
    if (!r) throw new Error('No active routine found.');
    return r;
}

/** The state with the active routine changed by `patch`. */
export function withActiveRoutine(s: WhatchadoinState, patch: Partial<Routine> | ((r: Routine) => Partial<Routine>)): WhatchadoinState {
    const active = activeRoutine(s);
    const p = typeof patch === 'function' ? patch(active) : patch;
    return { ...s, routines: s.routines.map((r) => (r.id === active.id ? { ...r, ...p, id: r.id } : r)) };
}

export { normName };

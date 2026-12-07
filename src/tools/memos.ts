/**
 * Memo tools, written once (Phase 4). The logic talks to a MemoStore; each runner picks the store:
 * vault notes when a vault is there (the Obsidian plugin's bridge, or the MCP's file-system host: the same notes the
 * Memo tab shows, his rule 2026-12-07), else the JSON memos in the state (the web app).
 */
import type { NoteItem, WhatchadoinState } from '../types/schema.ts';
import { placeMemo } from '../services/memoScope.ts';
import { findByNameOrId } from '../utils/lookup.ts';
import { clientIdOf, deduped, newId, normName, nowIso, pickName, type Inputs, type ToolCtx, type ToolResult } from './common.ts';

export interface RoutineRef { id: string; name: string }
export interface MemoView { id: string; name: string; content: string; isLife: boolean; folderId?: string | null }
export interface MemoDraft { id: string; name: string; content: string; isLife: boolean; folderId: string | null; at: string }

export interface MemoStore {
    /** Life memos and this routine's memos. */
    list(routine: RoutineRef): Promise<MemoView[]>;
    create(routine: RoutineRef, draft: MemoDraft): Promise<MemoView>;
    edit(routine: RoutineRef, memo: MemoView, change: { name?: string; content?: string; at: string }): Promise<MemoView>;
    /** Vault: unlinks (the note stays in the vault); JSON: deletes. */
    remove(routine: RoutineRef, memo: MemoView): Promise<{ unlinkedOnly: boolean }>;
}

/** What a vault offers (the plugin bridge, or the MCP's file-system host). Paths are vault-relative. */
export interface VaultNotes {
    list(): Promise<Array<{ path: string; name: string; scopes: string[] }>>;
    read(path: string): Promise<string>;
    write(path: string, body: string): Promise<void>;
    create(req: { name: string; scopes: string[]; body?: string }): Promise<string>;
    rename(path: string, name: string): Promise<string>;
    unlink(path: string): Promise<void>;
}

export function vaultMemoStore(vault: VaultNotes, routineNames: () => string[]): MemoStore {
    return {
        async list(routine) {
            const names = routineNames();
            const mine = (await vault.list()).map((m) => ({ m, place: placeMemo(m.scopes, routine.name, names) }))
                .filter(({ place }) => place.isLife || place.inActiveRoutine);
            return Promise.all(mine.map(async ({ m, place }) => ({ id: m.path, name: m.name, content: await vault.read(m.path), isLife: place.isLife })));
        },
        async create(routine, d) {
            const path = await vault.create({ name: d.name, scopes: [d.isLife ? 'life' : routine.name], body: d.content });
            return { id: path, name: d.name, content: d.content, isLife: d.isLife };
        },
        async edit(_routine, memo, c) {
            // rename first: a taken name fails before anything is written
            const id = c.name ? await vault.rename(memo.id, c.name) : memo.id;
            if (c.content !== undefined) await vault.write(id, c.content);
            return { ...memo, id, name: c.name || memo.name, content: c.content ?? memo.content };
        },
        async remove(_routine, memo) {
            await vault.unlink(memo.id);
            return { unlinkedOnly: true };
        }
    };
}

/** JSON memos: routine memos in plans.byRoutine[routineId], life memos in plans.lifePlans. */
export function jsonMemoStore(get: () => WhatchadoinState, set: (s: WhatchadoinState) => void): MemoStore {
    const view = (n: NoteItem, isLife: boolean): MemoView => ({ id: n.id, name: n.name || n.title || 'Untitled Memo', content: n.content || '', isLife, folderId: n.folderId ?? null });
    const listOf = (s: WhatchadoinState, routine: RoutineRef, isLife: boolean): NoteItem[] => (isLife ? s.plans.lifePlans : s.plans.byRoutine[routine.id] ?? []);
    const save = (routine: RoutineRef, isLife: boolean, change: (list: NoteItem[]) => NoteItem[]) => {
        const s = get();
        const next = change(listOf(s, routine, isLife));
        set({ ...s, plans: isLife ? { ...s.plans, lifePlans: next } : { ...s.plans, byRoutine: { ...s.plans.byRoutine, [routine.id]: next } } });
    };
    return {
        async list(routine) {
            const s = get();
            return [...listOf(s, routine, true).map((n) => view(n, true)), ...listOf(s, routine, false).map((n) => view(n, false))];
        },
        async create(routine, d) {
            const note: NoteItem = { id: d.id, name: d.name, content: d.content, folderId: d.folderId, createdAt: d.at, updatedAt: d.at, isLife: d.isLife };
            save(routine, d.isLife, (list) => [...list, note]);
            return view(note, d.isLife);
        },
        async edit(routine, memo, c) {
            const edited = { ...memo, name: c.name || memo.name, content: c.content ?? memo.content };
            save(routine, memo.isLife, (list) => list.map((n) => (n.id === memo.id ? { ...n, name: edited.name, content: edited.content, updatedAt: c.at } : n)));
            return edited;
        },
        async remove(routine, memo) {
            save(routine, memo.isLife, (list) => list.filter((n) => n.id !== memo.id));
            return { unlinkedOnly: false };
        }
    };
}

/** The routine a memo tool works in: `routineId` if given, else the active one. */
export function memoRoutine(s: WhatchadoinState, i: Inputs): RoutineRef {
    const r = s.routines.find((x) => x.id === (i.routineId || s.activeRoutineId)) ?? s.routines[0];
    if (!r) throw new Error('No routine found.');
    return { id: r.id, name: r.name || '' };
}

const where = (isLife: boolean) => (isLife ? 'Life Memos' : 'Routine Memos');
const narrow = (i: Inputs) => (m: MemoView) => typeof i.isLife !== 'boolean' || m.isLife === i.isLife;

async function memoRef(store: MemoStore, routine: RoutineRef, i: Inputs): Promise<MemoView> {
    const memo = findByNameOrId((await store.list(routine)).filter(narrow(i)), i.memoId, i.name);
    if (!memo) throw new Error(`Memo '${i.memoId || i.name}' not found.`);
    return memo;
}

export type MemoTool = (store: MemoStore, routine: RoutineRef, inputs: Inputs, ctx?: ToolCtx) => Promise<ToolResult>;

const tools = {
    read_memos: async (store, routine, i = {}) => {
        const memos = (await store.list(routine)).filter(narrow(i));
        return { totalMemos: memos.length, memos };
    },

    create_memo: async (store, routine, i, ctx = {}) => {
        const name = pickName(i);
        if (!name) throw new Error('Memo name is required.');
        const isLife = Boolean(i.isLife);
        const cid = clientIdOf(i);
        const same = (await store.list(routine)).filter((m) => m.isLife === isLife);
        // a vault memo's id is its path, so a clientId retry is also matched by name (retries stay safe)
        const existing = (cid && same.find((m) => m.id === cid)) || (i.allowDuplicate === true ? undefined : same.find((m) => normName(m.name) === normName(name)));
        if (existing) return deduped('memo', existing.name, existing);
        const memo = await store.create(routine, { id: newId(i, ctx), name, content: String(i.content ?? ''), isLife, folderId: i.folderId || null, at: nowIso(ctx) });
        return { success: true, memo, message: `Created memo '${name}' in ${where(isLife)}.` };
    },

    edit_memo: async (store, routine, i, ctx = {}) => {
        const memo = await memoRef(store, routine, i);
        const name = typeof i.newName === 'string' ? i.newName.trim() : '';
        const edited = await store.edit(routine, memo, { ...(name ? { name } : {}), ...(i.content !== undefined ? { content: String(i.content) } : {}), at: nowIso(ctx) });
        return { success: true, memo: edited, message: `Updated memo '${edited.name}' in ${where(edited.isLife)}.` };
    },

    delete_memo: async (store, routine, i) => {
        const memo = await memoRef(store, routine, i);
        const { unlinkedOnly } = await store.remove(routine, memo);
        return { success: true, unlinkedOnly, message: unlinkedOnly ? `Unlinked memo '${memo.name}' (the note stays in the vault).` : `Deleted memo '${memo.name}' from ${where(memo.isLife)}.` };
    }
} satisfies Record<string, MemoTool>;

export type MemoToolName = keyof typeof tools;
export const memoTools: Record<MemoToolName, MemoTool> = tools;
export const isMemoTool = (name: string): name is MemoToolName => Object.hasOwn(memoTools, name);

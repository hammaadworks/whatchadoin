import {dispatchAppEvent} from '../utils/events';
/**
 * Memo tools for the in-app assistant and browser WebMCP (2026-12-07 audit: they used to read/write keys the storage
 * bridge drops, so they reported success and saved nothing). One adapter, two stores:
 * plugin mode = vault notes (the same ones the Memo tab shows), web app = JSON memos in the state file.
 */
import { getVaultMemos } from './vaultMemos';
import { placeMemo } from './memoScope';
import { storageManager } from './storageManager';
import { findByNameOrId } from '../utils/lookup';
import type { NoteItem } from '../types/schema';

export interface MemoView { id: string; name: string; content: string; isLife: boolean }
interface RoutineRef { id: string; name: string }

/** MemoPane refreshes on this (vault mode also refreshes from the vault's own change events). */
const changed = () => dispatchAppEvent('whatchadoin_memos_updated');
const routineNames = () => storageManager.getState().routines.map(r => r.name || '');

export async function readMemos(routine: RoutineRef): Promise<MemoView[]> {
    const vault = getVaultMemos();
    if (vault) {
        const names = routineNames();
        const mine = (await vault.list()).map(m => ({ m, place: placeMemo(m.scopes, routine.name, names) }))
            .filter(({ place }) => place.isLife || place.inActiveRoutine);
        return Promise.all(mine.map(async ({ m, place }) => ({ id: m.path, name: m.name, content: await vault.read(m.path), isLife: place.isLife })));
    }
    const { routineMemos, lifeMemos } = storageManager.getMemos(routine.id);
    const view = (n: NoteItem, isLife: boolean): MemoView => ({ id: n.id, name: n.name || n.title || 'Untitled Memo', content: n.content || '', isLife });
    return [...lifeMemos.map(n => view(n, true)), ...routineMemos.map(n => view(n, false))];
}

export async function createMemo(routine: RoutineRef, name: string, content: string, isLife: boolean): Promise<MemoView> {
    const vault = getVaultMemos();
    if (vault) {
        const path = await vault.create({ name, scopes: [isLife ? 'life' : routine.name], body: content });
        changed();
        return { id: path, name, content, isLife };
    }
    const at = new Date().toISOString();
    const note: NoteItem = { id: crypto.randomUUID(), name, content, folderId: null, createdAt: at, updatedAt: at, isLife };
    const { routineMemos, lifeMemos } = storageManager.getMemos(routine.id);
    if (isLife) storageManager.updateLifeMemos([...lifeMemos, note]);
    else storageManager.updateMemos(routine.id, [...routineMemos, note]);
    changed();
    return { id: note.id, name, content, isLife };
}

/** The memo by id (vault path or JSON id) or name; isLife narrows where to look. */
async function findMemo(routine: RoutineRef, id: unknown, name: unknown, isLife?: boolean): Promise<MemoView> {
    const all = (await readMemos(routine)).filter(m => isLife === undefined || m.isLife === isLife);
    const hit = findByNameOrId(all, id, name);
    if (!hit) throw new Error(`Memo '${id || name}' not found.`);
    return hit;
}

export async function editMemo(routine: RoutineRef, q: { memoId?: string; name?: string; isLife?: boolean; newName?: string; content?: string }): Promise<MemoView> {
    const memo = await findMemo(routine, q.memoId, q.name, q.isLife);
    const vault = getVaultMemos();
    if (vault) {
        if (q.content !== undefined) await vault.write(memo.id, q.content);
        const id = q.newName?.trim() ? await vault.rename(memo.id, q.newName.trim()) : memo.id;
        changed();
        return { ...memo, id, name: q.newName?.trim() || memo.name, content: q.content ?? memo.content };
    }
    const edit = (list: NoteItem[]) => list.map(n => (n.id === memo.id
        ? { ...n, name: q.newName?.trim() || n.name, content: q.content ?? n.content, updatedAt: new Date().toISOString() } : n));
    const { routineMemos, lifeMemos } = storageManager.getMemos(routine.id);
    if (memo.isLife) storageManager.updateLifeMemos(edit(lifeMemos));
    else storageManager.updateMemos(routine.id, edit(routineMemos));
    changed();
    return { ...memo, name: q.newName?.trim() || memo.name, content: q.content ?? memo.content };
}

/** Web app: deletes the JSON memo. Plugin: unlinks the note from whatchadoin (the note itself stays in the vault). */
export async function deleteMemo(routine: RoutineRef, q: { memoId?: string; name?: string; isLife?: boolean }): Promise<{ name: string; unlinkedOnly: boolean }> {
    const memo = await findMemo(routine, q.memoId, q.name, q.isLife);
    const vault = getVaultMemos();
    if (vault) {
        await vault.unlink(memo.id);
        changed();
        return { name: memo.name, unlinkedOnly: true };
    }
    const { routineMemos, lifeMemos } = storageManager.getMemos(routine.id);
    if (memo.isLife) storageManager.updateLifeMemos(lifeMemos.filter(n => n.id !== memo.id));
    else storageManager.updateMemos(routine.id, routineMemos.filter(n => n.id !== memo.id));
    changed();
    return { name: memo.name, unlinkedOnly: false };
}

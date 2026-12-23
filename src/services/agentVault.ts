/**
 * Where whatchadoin_ai reads and writes notes, under Safe and Direct mode (D19-D21, D43) and the private-memo switch (D46).
 *
 * Obsidian plugin: every vault read and write goes through the plugin's `vault` bridge ops, and the plugin enforces the
 * rules itself (Safe mode refuses writes outside the AI folder and writes a proposal instead; read-only folders are never
 * written; private memos stay closed when the switch is off). Web app: no vault, so the same contract runs on the JSON
 * memos: captures and proposals are memos in the AI memo folder (webAiFolder); Direct mode edits memos with a change log memo
 * and an Undo per change (the earlier text is kept on this device).
 */
import type {FolderItem, NoteItem, WhatchadoinState} from '../types/schema';
import {storageManager} from './storageManager';
import {getVaultMemos} from './vaultMemos';
import {dispatchAppEvent} from '../utils/events';
import {memoFrontmatter, splitFrontmatter} from './memoScope';
import {vaultMemoStore, jsonMemoStore, type MemoStore} from '../tools/memos';
import type {AgentSettings} from './agentSettings';
import {ymdLocal} from '../utils/localDate';
import {WEB_AI_FOLDER} from '../utils/vaultFolders';

export interface NoteWriteResult {
    status: 'applied' | 'proposed' | 'refused';
    /** The note changed (applied) or the one the proposal is about. */
    path: string;
    /** Applied outside the AI folder in Direct mode: the change log id, for Undo. */
    changeId?: string;
    /** Safe mode: where the proposal file was written. */
    proposal?: string;
    message: string;
}

export interface NoteWriteRequest {
    path: string;
    why: string;
    /** Full new text of the note (frontmatter included). */
    text?: string;
    /** A new note: a free name is picked; in Safe mode it is made inside the AI folder. */
    create?: boolean;
    /** New file name (no folder, no .md). */
    rename?: string;
    /** Stop treating the note as a memo (removes its whatchadoin-memo key). */
    unlinkMemo?: boolean;
}

export interface VaultHit { path: string; name: string; snippet?: string }

/**
 * The plugin's vault ops (obsidian-plugin/main.ts, `vault*` / `ai*`). `hidePrivate` and `hideJournal` (Public Mode) can
 * only add hiding; the plugin enforces both.
 */
type Hide = {hidePrivate?: boolean; hideJournal?: boolean};
export interface AgentVaultHost {
    instructions(): Promise<Array<{path: string; text: string; truncated: boolean}>>;
    search(req: {query: string; limit?: number} & Hide): Promise<VaultHit[]>;
    read(req: {path: string} & Hide): Promise<{path: string; text: string}>;
    list(req: {folder: string} & Hide): Promise<{folders: string[]; notes: VaultHit[]}>;
    backlinks(req: {path: string} & Hide): Promise<string[]>;
    /** One page of notes changed at or after `since`, oldest first; `after` = the previous page's last note. */
    changed(req: {since: number; limit?: number; after?: {mtime: number; path: string}} & Hide): Promise<Array<{path: string; mtime: number; text: string}>>;
    /** How many notes `changed` would page through (the rescan asks before a long, costly scan). */
    changedCount(req: {since: number; after?: {mtime: number; path: string}} & Hide): Promise<number>;
    write(req: NoteWriteRequest): Promise<NoteWriteResult>;
    capture(req: {title: string; text: string; scopes?: string[]}): Promise<{path: string}>;
    undo(changeId: string): Promise<string>;
}

export function getAgentVault(): AgentVaultHost | null {
    if (typeof window === 'undefined') return null;
    return (window as unknown as {__WHATCHADOIN_HOST__?: {vault?: AgentVaultHost}}).__WHATCHADOIN_HOST__?.vault ?? null;
}

export const PRIVATE_MEMO_TEXT = 'This is a private memo; access is off.';

/** The one note-writing contract both surfaces honour. */
export interface NoteWriter {
    capture(title: string, text: string): Promise<string>;
    write(req: NoteWriteRequest): Promise<NoteWriteResult>;
    undo(changeId: string): Promise<string>;
}

export function noteWriter(settings: AgentSettings): NoteWriter {
    const vault = getAgentVault();
    if (vault) {
        return {
            capture: async (title, text) => (await vault.capture({title, text})).path,
            write: (req) => vault.write(req),
            undo: (id) => vault.undo(id),
        };
    }
    return jsonNoteWriter(settings, () => storageManager.getState(), (s) => { storageManager.updateState(() => s); });
}

// ---- web: the same contract on JSON memos -------------------------------------------------------------------------

interface JsonChange { id: string; where: string; before: NoteItem | null; after: NoteItem | null; at: string; why: string; undone?: boolean }
export const CHANGES_KEY = 'whatchadoin_ai_changes';
const MAX_CHANGES = 50;
const CHANGE_LOG = 'Change log';

const readChanges = (): JsonChange[] => {
    try { return JSON.parse(localStorage.getItem(CHANGES_KEY) || '[]'); } catch { return []; }
};
const writeChanges = (list: JsonChange[]) => {
    try { localStorage.setItem(CHANGES_KEY, JSON.stringify(list.slice(-MAX_CHANGES))); } catch { /* storage blocked */ }
};

/** Every JSON memo with where it lives: 'life' or a routine id. */
function allMemos(s: WhatchadoinState): Array<{where: string; note: NoteItem}> {
    return [
        ...s.plans.lifePlans.map(note => ({where: 'life', note})),
        ...Object.entries(s.plans.byRoutine ?? {}).flatMap(([where, list]) => list.map(note => ({where, note}))),
    ];
}

const memoName = (n: NoteItem) => n.name || n.title || 'Untitled Memo';

/**
 * The web app's AI memo folder: the one set in its settings, else "whatchadoin_ai", a flat JSON memo folder name
 * (D148: a slash would nest it when memos move to the vault; the move maps it to the vault's AI folder instead).
 */
export const webAiFolder = (settings: Pick<AgentSettings, 'aiFolder'>) =>
    (settings.aiFolder && !settings.aiFolder.includes('/') ? settings.aiFolder : '') || WEB_AI_FOLDER;

export function jsonNoteWriter(settings: AgentSettings, get: () => WhatchadoinState, set: (s: WhatchadoinState) => void, newId: () => string = () => crypto.randomUUID()): NoteWriter {
    const stamp = () => new Date().toISOString();
    const aiFolderName = () => webAiFolder(settings);

    /** The AI folder (a life memo folder), made on first use. */
    const aiFolderId = (): string => {
        const s = get();
        const folderName = aiFolderName();
        const found = s.plans.lifeFolders.find(f => f.name === folderName);
        if (found) return found.id;
        const folder: FolderItem = {id: newId(), name: folderName, isLife: true, createdAt: stamp()};
        set({...s, plans: {...s.plans, lifeFolders: [...s.plans.lifeFolders, folder]}});
        return folder.id;
    };
    const putNote = (where: string, note: NoteItem | null, id: string) => {
        const s = get();
        const edit = (list: NoteItem[]) => {
            const i = list.findIndex(n => n.id === id);
            if (!note) return list.filter(n => n.id !== id);
            return i >= 0 ? list.map(n => (n.id === id ? note : n)) : [...list, note];
        };
        set(where === 'life'
            ? {...s, plans: {...s.plans, lifePlans: edit(s.plans.lifePlans)}}
            : {...s, plans: {...s.plans, byRoutine: {...s.plans.byRoutine, [where]: edit(s.plans.byRoutine[where] ?? [])}}});
        dispatchAppEvent('whatchadoin_memos_updated');
    };
    const newMemo = (name: string, content: string): NoteItem => {
        const folderId = aiFolderId();
        const at = stamp();
        const taken = new Set(get().plans.lifePlans.filter(n => n.folderId === folderId).map(memoName));
        let unique = name;
        for (let i = 2; taken.has(unique); i++) unique = `${name} ${i}`;
        const note: NoteItem = {id: newId(), name: unique, content, folderId, isLife: true, isPublic: false, createdAt: at, updatedAt: at};
        putNote('life', note, note.id);
        return note;
    };
    const logLine = (line: string) => {
        const folderId = aiFolderId();
        const log = get().plans.lifePlans.find(n => n.folderId === folderId && memoName(n) === CHANGE_LOG);
        if (!log) { newMemo(CHANGE_LOG, `${line}\n`); return; }
        putNote('life', {...log, content: `${line}\n${log.content || ''}`, updatedAt: stamp()}, log.id);
    };
    const find = (target: string) => {
        const list = allMemos(get());
        return list.find(m => m.note.id === target) ?? list.find(m => memoName(m.note).toLowerCase() === target.trim().toLowerCase());
    };

    return {
        async capture(title, text) {
            return newMemo(title || 'Capture', text).id;
        },
        async write(req) {
            if (req.create) {
                const note = newMemo(req.rename || req.path || 'Note', req.text ?? '');
                return {status: 'applied', path: note.id, message: `Saved "${memoName(note)}" in ${aiFolderName()}.`};
            }
            const hit = find(req.path);
            if (!hit) return {status: 'refused', path: req.path, message: `No memo named "${req.path}".`};
            const aiId = get().plans.lifeFolders.find(f => f.name === aiFolderName())?.id;
            const inside = !!aiId && hit.where === 'life' && hit.note.folderId === aiId;
            const name = memoName(hit.note);
            const nextNote: NoteItem | null = req.unlinkMemo ? null
                : {...hit.note, ...(req.rename ? {name: req.rename} : {}), ...(req.text !== undefined ? {content: req.text} : {}), updatedAt: stamp()};
            if (!inside && settings.mode === 'safe') {
                const change = req.unlinkMemo ? 'Delete this memo.' : req.rename ? `Rename it to "${req.rename}".` : `Replace its text with:\n\n${req.text ?? ''}`;
                const p = newMemo(`Proposal · ${name}`, `Memo: ${name}\nWhy: ${req.why}\n\n${change}\n`);
                return {status: 'proposed', path: hit.note.id, proposal: p.id, message: `Safe mode: "${name}" was not changed; I wrote a proposal in ${aiFolderName()} ("${memoName(p)}") for you to apply.`};
            }
            putNote(hit.where, nextNote, hit.note.id);
            if (inside) return {status: 'applied', path: hit.note.id, message: `Updated "${name}".`};
            const id = newId().slice(0, 8);
            writeChanges([...readChanges(), {id, where: hit.where, before: hit.note, after: nextNote, at: stamp(), why: req.why}]);
            logLine(`- ${ymdLocal(new Date())} · ${req.unlinkMemo ? 'Deleted' : 'Edited'} "${name}" · ${req.why} · change ${id}`);
            return {status: 'applied', path: hit.note.id, changeId: id, message: `${req.unlinkMemo ? 'Deleted' : 'Edited'} "${name}" (change ${id}, Undo available).`};
        },
        async undo(changeId) {
            const list = readChanges();
            const rec = list.find(c => c.id === changeId);
            if (!rec) return `No change ${changeId} on this device.`;
            if (rec.undone) return `Change ${changeId} was already undone.`;
            const id = (rec.before ?? rec.after)!.id;
            const now = allMemos(get()).find(m => m.note.id === id)?.note ?? null;
            const same = (a: NoteItem | null, b: NoteItem | null) => (a?.content ?? null) === (b?.content ?? null) && (a ? memoName(a) : null) === (b ? memoName(b) : null);
            if (!same(now, rec.after)) return `Not undone: the memo changed since change ${changeId}.`;
            putNote(rec.where, rec.before, id);
            writeChanges(list.map(c => (c.id === changeId ? {...c, undone: true} : c)));
            logLine(`- ${ymdLocal(new Date())} · Undid change ${changeId}`);
            return `Undid change ${changeId}.`;
        },
    };
}

// ---- the memo tools as whatchadoin_ai runs them -------------------------------------------------------------------

/**
 * The memo store for whatchadoin_ai's memo tools: reads honour the private-memo switch and Public Mode; writes go
 * through the NoteWriter, so Safe mode turns an edit into a proposal (D43). `notes` collects what each write did.
 */
export function aiMemoStore(settings: AgentSettings, hidePrivate: boolean, notes: NoteWriteResult[]): MemoStore {
    const vault = getAgentVault();
    const memos = getVaultMemos();
    const writer = noteWriter(settings);
    if (vault && memos) {
        const routineNames = () => storageManager.getState().routines.map(r => r.name || '');
        const raw = async (path: string) => (await vault.read({path, hidePrivate})).text;
        const record = async (req: NoteWriteRequest) => { const r = await writer.write(req); notes.push(r); if (r.status === 'refused') throw new Error(r.message); return r; };
        return vaultMemoStore({
            list: () => memos.list(), // names stay visible; a private memo's text is closed by read()
            read: async (path) => raw(path).then(t => splitFrontmatter(t).body, (e: Error) => (/private memo/i.test(e.message) ? PRIVATE_MEMO_TEXT : Promise.reject(e))),
            write: async (path, body) => { await record({path, text: splitFrontmatter(await raw(path)).frontmatter + body, why: 'memo edit'}); },
            create: async ({name, scopes, body}) => {
                if (settings.mode === 'safe') { const p = (await vault.capture({title: name, text: body ?? '', scopes})).path; notes.push({status: 'applied', path: p, message: `Saved memo "${name}" in the AI folder (Safe mode).`}); return p; }
                const cfg = await memos.config();
                return (await record({path: `${cfg.memoFolder ? `${cfg.memoFolder}/` : ''}${name}.md`, text: memoFrontmatter(scopes) + (body ?? ''), create: true, why: 'new memo'})).path;
            },
            rename: async (path, name) => { const r = await record({path, rename: name, why: 'memo rename'}); return r.status === 'applied' ? r.path : path; },
            unlink: async (path) => { await record({path, unlinkMemo: true, why: 'memo removed'}); },
        }, routineNames);
    }
    // web: JSON memos; private = not isPublic (D45)
    const base = jsonMemoStore(() => storageManager.getState(), s => { storageManager.updateState(() => s); });
    const isPrivate = (id: string) => !allMemos(storageManager.getState()).find(m => m.note.id === id)?.note.isPublic;
    const record = async (req: NoteWriteRequest) => { const r = await writer.write(req); notes.push(r); if (r.status === 'refused') throw new Error(r.message); return r; };
    return {
        list: async (r) => (await base.list(r)).map(m => (hidePrivate && isPrivate(m.id) ? {...m, content: PRIVATE_MEMO_TEXT} : m)),
        create: async (routine, d) => {
            if (settings.mode === 'direct') return base.create(routine, d); // Direct: a memo where the user keeps memos
            const r = await record({path: d.name, rename: d.name, text: d.content, create: true, why: 'new memo'});
            return {id: r.path, name: d.name, content: d.content, isLife: true};
        },
        edit: async (_r, memo, c) => {
            const r = await record({path: memo.id, why: 'memo edit', ...(c.name ? {rename: c.name} : {}), ...(c.content !== undefined ? {text: c.content} : {})});
            return r.status === 'applied' ? {...memo, name: c.name || memo.name, content: c.content ?? memo.content} : memo;
        },
        remove: async (_r, memo) => { await record({path: memo.id, unlinkMemo: true, why: 'memo removed'}); return {unlinkedOnly: false}; },
    };
}

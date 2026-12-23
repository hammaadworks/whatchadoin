/**
 * How whatchadoin_ai (chat and Talk) runs one tool call. One runner, both surfaces:
 * - planner tools go to the app's `executeTool` (useAppTools), in this tab only (no BroadcastChannel: a second open copy
 *   never runs the call again, A.3);
 * - Public Mode: reads see public items only, and a write may touch a public item only (the tool is tried on the public
 *   view first; if the item is not there, nothing is written);
 * - memo tools and note tools honour Safe/Direct mode and the private-memo switch (services/agentVault);
 * - every planner write gets an Undo in the toast (features/ai/stateUndo); a bad call becomes one plain line.
 */
import {storageManager} from '../../services/storageManager';
import {isSharedTool, resolveToolName, sharedTools} from '../../tools';
import {isMemoTool, memoRoutine, memoTools} from '../../tools/memos';
import {isJournalTool, journalTools} from '../../tools/journal';
import {getVaultMemos} from '../../services/vaultMemos';
import {inJournal} from '../../utils/vaultPath';
import {holdsJournal} from '../../utils/dailyNotes';
import {publicState} from '../../utils/publicState';
import {toast} from '../../utils/toast';
import {viewTemplateOf} from '../../utils/viewTemplate';
import {aiMemoStore, getAgentVault, noteWriter, type NoteWriteResult} from '../../services/agentVault';
import type {AgentSettings} from '../../services/agentSettings';
import {diffState, revertChanges} from './stateUndo';
import {AGENT_TOOL_NAMES} from './agentTools';

export interface RunOutcome {
    ok: boolean;
    /** What the model reads back. */
    content: string;
    /** One plain line for the screen ("Ticked Fajr", or what went wrong). */
    label: string;
    /** Puts the change back (planner writes and logged note changes). */
    undo?: () => void;
}

export interface RunnerOptions {
    executeTool: (name: string, args: Record<string, unknown>) => Promise<unknown>;
    /** Public Mode; a function = read at every call (Talk keeps running when it is switched off mid-talk). */
    publicMode: boolean | (() => boolean);
    settings: AgentSettings;
    /** Goal rescan (part F), given by the caller so the runner stays free of the model. */
    /** `confirm`: the user said yes to a long, costly scan (more than one model call). */
    rescanGoals?: (args: {confirm: boolean}) => Promise<{message: string; undo?: () => void}>;
    /** Talk: a destructive call that still needs a spoken yes returns the question to ask; null = go ahead. */
    needsYes?: (name: string, args: Record<string, unknown>, question?: string) => string | null | Promise<string | null>;
    /** Off in tests. */
    notify?: boolean;
}

const MAX_RESULT = 20_000;
export const DESTRUCTIVE = /^(delete_|clear_|reset_counter$|archive_routine$)/;

const asText = (v: unknown) => {
    const s = typeof v === 'string' ? v : JSON.stringify(v ?? {message: 'Done.'});
    return s.length > MAX_RESULT ? `${s.slice(0, MAX_RESULT)}… [cut: ask for less]` : s;
};
const messageOf = (v: unknown, fallback: string) => {
    const m = v && typeof v === 'object' ? (v as {message?: unknown}).message : undefined;
    return typeof m === 'string' && m ? m : fallback;
};
const plain = (name: string) => name.replace(/_/g, ' ');
/** "read_quick_tasks" → "Read quick tasks": the screen line when a tool says nothing itself. */
const sentence = (name: string) => { const p = plain(name); return p.charAt(0).toUpperCase() + p.slice(1); };

export function createToolRunner(o: RunnerOptions) {
    const isPublic = () => (typeof o.publicMode === 'function' ? o.publicMode() : o.publicMode);
    // getters: Public Mode is read at the moment of each call
    const privacy = () => ({hidePrivate: isPublic() || !o.settings.agentsReadPrivateMemos, hideJournal: isPublic()});
    const notify = o.notify !== false;

    const announce = (label: string, undo?: () => void) => { if (notify) toast(label, undo); };
    /** rescan_goals already answered "Not started… (the cost)" through this runner: only then may confirm: true count. */
    let costTold = false;

    /**
     * Runs `act` and gives back an Undo for what it changed in the planner. `sync`: the tool writes before its promise
     * returns (every shared tool: applyTool is synchronous), so the state is read right then and a change that lands
     * while we await (MCP, sync, another tap) never joins this tool's Undo. Async tools (memos, journal) are read after
     * the await. shortcut: an outside change during an async memo/journal write can join its Undo; Talk runs calls one
     * at a time, so only outside writers can do that.
     */
    async function withUndo<T>(act: () => Promise<T>, sync = false): Promise<{value: T; undo?: () => void}> {
        const before = storageManager.getState();
        const pending = act();
        const syncAfter = sync ? storageManager.getState() : null;
        const value = await pending;
        const changes = diffState(before, syncAfter ?? storageManager.getState());
        if (!changes.length) return {value};
        return {
            value,
            undo: () => {
                const {state, conflicts} = revertChanges(storageManager.getState(), changes);
                storageManager.updateState(() => state);
                if (notify) toast(conflicts ? `Undone, except ${conflicts} part${conflicts > 1 ? 's' : ''} changed since.` : 'Undone.');
            },
        };
    }

    /** Public Mode: the journal folders (private, D108) are out of reach of the vault tools. null = nothing to hide. */
    async function journalFolders(): Promise<string[] | null> {
        if (!isPublic()) return null;
        const c = await getVaultMemos()?.config().catch(() => null);
        // the current journal folder and every past one (D148): entries written there are private too
        const list = [...(c?.journalFolders ?? []), ...(c?.journalFolder ? [c.journalFolder] : [])].filter(f => typeof f === 'string' && f);
        return list.length ? list : null;
    }
    // the plugin enforces this too (hideJournal); here it is a second check, normalised the same way (utils/vaultPath)
    const inFolder = (path: string, folders: string[] | null) => !!folders?.some(f => inJournal(path, f));

    async function agentTool(name: string, a: Record<string, unknown>): Promise<RunOutcome> {
        const vault = getAgentVault();
        const str = (k: string) => (typeof a[k] === 'string' ? a[k] as string : '');
        if (name.startsWith('vault_') && !vault) return {ok: false, content: 'Error: vault tools exist only in the Obsidian plugin.', label: `${plain(name)}: only in Obsidian`};
        const journal = name.startsWith('vault_') ? await journalFolders() : null;
        if ((name === 'vault_read' || name === 'vault_backlinks' || name === 'vault_list') && inFolder(str('path') || str('folder'), journal)) return refusePublic('The journal is private');
        switch (name) {
            case 'vault_search': return read((await vault!.search({query: str('query'), limit: Math.min(Number(a.limit) || 20, 50), ...privacy()})).filter(h => !inFolder(h.path, journal)), 'Searched the vault');
            case 'vault_read': {
                const note = await vault!.read({path: str('path'), ...privacy()});
                // second check (the plugin hides these too): a note holding the journal's section is private in Public Mode (D136)
                if (isPublic() && holdsJournal(note.text)) return refusePublic('The journal is private');
                return read(note, `Read ${str('path')}`);
            }
            case 'vault_list': {
                const l = await vault!.list({folder: str('folder'), ...privacy()});
                return read(journal ? {folders: l.folders.filter(f => !inFolder(f, journal)), notes: l.notes.filter(n => !inFolder(n.path, journal))} : l, `Listed ${str('folder') || 'the vault'}`);
            }
            case 'vault_backlinks': return read((await vault!.backlinks({path: str('path'), ...privacy()})).filter(p => !inFolder(p, journal)), `Backlinks of ${str('path')}`);
            case 'capture_note': {
                const path = await noteWriter(o.settings).capture(str('title'), str('text'));
                const label = `Saved note "${str('title')}"`;
                announce(label);
                return {ok: true, content: asText({success: true, path, message: label}), label};
            }
            case 'edit_note': {
                const w = noteWriter(o.settings);
                const r = await w.write({path: str('path'), why: str('why') || 'asked in chat', ...(a.text !== undefined ? {text: String(a.text)} : {}), ...(str('rename') ? {rename: str('rename')} : {})});
                return noteOutcome(r, w.undo);
            }
            case 'undo_note_change': {
                const msg = await noteWriter(o.settings).undo(str('changeId'));
                announce(msg);
                return {ok: !/^(Not|No )/.test(msg), content: msg, label: msg};
            }
            case 'rescan_goals': {
                // it adds private goals and says their names: never with someone watching (D128)
                if (isPublic()) return refusePublic('Rescanning notes for goals');
                if (!o.rescanGoals) return {ok: false, content: 'Error: rescan is not available here.', label: 'Rescan not available'};
                // confirm counts only after this runner (one chat turn, or one talk) already told the cost; in Talk the
                // user's own yes is needed too (spoken in a later turn, or the on-screen Yes)
                let confirm = a.confirm === true && costTold;
                if (confirm && o.needsYes) {
                    const ask = await o.needsYes('rescan_goals', {}, 'Run the long rescan of your notes?');
                    if (ask) return {ok: false, content: `Not started yet: ask the user "${ask}" and call again with confirm: true only after their yes.`, label: `Waiting for a yes: ${ask}`};
                    confirm = true;
                }
                const r = await o.rescanGoals({confirm});
                const notStarted = /Not started\./.test(r.message);
                if (notStarted) costTold = true;
                const tell = notStarted ? ' Tell the user the cost; if they say yes, call rescan_goals again with confirm: true.' : '';
                return {ok: true, content: r.message + tell, label: r.message, undo: r.undo};
            }
        }
        return {ok: false, content: `Error: unknown tool ${name}`, label: `Unknown tool ${name}`};
    }

    const read = (value: unknown, label: string): RunOutcome => ({ok: true, content: asText(value), label});
    const refusePublic = (what: string): RunOutcome => {
        const msg = `${what} is not available while Public Mode is on.`;
        return {ok: false, content: `Error: ${msg}`, label: msg};
    };

    /** Public Mode and the journal (private, no public switch, D108): only the Daily Gist without its journal part. */
    async function publicJournalTool(name: string, a: Record<string, unknown>): Promise<RunOutcome> {
        if (name !== 'read_daily_gist') return refusePublic('The journal');
        const out = await journalTools.read_daily_gist({
            store: {read: async () => ({months: [], days: []}), target: async () => '', append: async () => { throw new Error('read only'); }},
            get: () => publicState(storageManager.getState()),
        }, a);
        const {journal: _private, ...rest} = out.result as Record<string, unknown>;
        return read(rest, 'Read the Daily Gist');
    }

    const noteOutcome = (r: NoteWriteResult, undo: (id: string) => Promise<string>): RunOutcome => {
        const u = r.changeId ? () => { void undo(r.changeId!).then(m => { if (notify) toast(m); }); } : undefined;
        if (r.status !== 'refused') announce(r.message, u);
        return {ok: r.status !== 'refused', content: asText(r), label: r.message, undo: u};
    };

    async function memoTool(name: string, a: Record<string, unknown>): Promise<RunOutcome> {
        const notes: NoteWriteResult[] = [];
        const store = aiMemoStore(o.settings, privacy().hidePrivate, notes);
        const {value, undo} = await withUndo(() => memoTools[name as keyof typeof memoTools](store, memoRoutine(storageManager.getState(), a), a));
        const said = notes.map(n => n.message);
        const label = said.length ? said.join(' ') : messageOf(value, sentence(name));
        const logged = notes.find(n => n.changeId);
        const w = noteWriter(o.settings);
        const u = undo ?? (logged ? () => { void w.undo(logged.changeId!).then(m => { if (notify) toast(m); }); } : undefined);
        if (name !== 'read_memos') announce(label, u);
        return {ok: true, content: asText(said.length ? {...value, notes: said} : value), label, undo: u};
    }

    /**
     * Public Mode (D142): the real run must touch what the trial on the public view found, nothing else. A quote edit
     * or delete goes by the id found there (text could match a private quote); an add never dedupes against a private
     * quote (its answer would show it) and starts public (D108).
     */
    function publicRun(name: string, args: Record<string, unknown>, trial: Record<string, unknown>): Record<string, unknown> {
        const found = (trial.quote as {id?: unknown} | undefined)?.id;
        if ((name === 'edit_quote' || name === 'delete_quote') && typeof found === 'string') {
            const {quote: _q, ...rest} = args;
            return name === 'delete_quote' ? {...(({text: _t, ...r}) => r)(rest), quoteId: found} : {...rest, quoteId: found};
        }
        if (name === 'add_quote') {
            const hidden = typeof args.clientId === 'string' && storageManager.getState().quotes.some(q => q.id === args.clientId && !q.isPublic);
            if (hidden) throw new Error('That clientId names a private quote; Public Mode is on.');
            return {...args, allowDuplicate: true, isPublic: true};
        }
        return args;
    }

    return async function run(rawName: string, args: Record<string, unknown>): Promise<RunOutcome> {
        const name = resolveToolName(rawName);
        try {
            if (o.needsYes && DESTRUCTIVE.test(name)) {
                const ask = await o.needsYes(name, args);
                if (ask) return {ok: false, content: `Not done yet: ask the user "${ask}" and call again with confirm: true only after a spoken yes.`, label: `Waiting for a yes: ${ask}`};
            }
            if (AGENT_TOOL_NAMES.has(name)) return await agentTool(name, args);
            if (isMemoTool(name)) return await memoTool(name, args);
            if (isPublic() && isJournalTool(name)) return await publicJournalTool(name, args);
            // a whole-collection write would reach private items too (clear_completed_tasks deletes every finished task;
            // a quote collection holds private quotes beside the public ones, D134)
            if (isPublic() && (/^clear_/.test(name) || name === 'delete_quote_collection')) return refusePublic(sentence(name));
            if (isPublic() && isSharedTool(name)) {
                // Public Mode: try it on the public view. A read answers from there; a miss means the item is private.
                let out;
                try {
                    out = sharedTools[name](publicState(storageManager.getState()), args, {viewTemplateOf});
                } catch (err) {
                    const msg = `${err instanceof Error ? err.message : String(err)} (Public Mode is on: only public items can be used.)`;
                    return {ok: false, content: `Error: ${msg}`, label: msg};
                }
                if (!out.state) return read(out.result, messageOf(out.result, sentence(name)));
                args = publicRun(name, args, out.result);
            }
            const {value, undo} = await withUndo(() => o.executeTool(name, args), isSharedTool(name) || name === 'navigate_app');
            const label = messageOf(value, sentence(name));
            if (undo) announce(label, undo);
            return {ok: true, content: asText(value), label, undo};
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            return {ok: false, content: `Error: ${msg}`, label: `${plain(name)}: ${msg}`};
        }
    };
}

export type ToolRunner = ReturnType<typeof createToolRunner>;

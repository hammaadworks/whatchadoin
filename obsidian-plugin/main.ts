import { App, FuzzySuggestModal, ItemView, MarkdownView, Notice, Plugin, PluginSettingTab, Setting, TFile, WorkspaceLeaf, normalizePath, requestUrl } from 'obsidian';
import { MEMO_KEY, parseScopes, safeNoteName, splitFrontmatter } from '../src/services/memoScope';
import { appendEntry, newJournalNote } from '../src/utils/journal';

/** The whole app (one HTML file), embedded at build time so a release is just main.js + manifest.json + styles.css. */
declare const __WCD_APP_HTML__: string;

const VIEW_TYPE = 'whatchadoin-view';
const DEFAULT_STATE_PATH = 'data/whatchadoin/routine.json';
const POLL_MS = 5_000;
const CONFLICT_RE = /^routine [^/]*\.json$|conflict/i;

/**
 * Stored in the plugin's own data.json (`.obsidian/plugins/whatchadoin/data.json`), never in routine.json.
 * `aiConfig` holds the assistant's provider profiles, API keys included, as the app's JSON string.
 */
interface WcdSettings {
    statePath: string;
    aiConfig: string | null;
    /** Where "+ Life memo" / "+ Routine memo" create notes (vault-relative folder). */
    memoFolder: string;
    /** Where the assistant drops captures and proposals (vault-relative folder). */
    aiFolder: string;
    /** Where the Daily Gist journal's month notes live (vault-relative folder), section 38. */
    journalFolder: string;
    /** Told to the assistant: where to save what it distils from the journal (free text, e.g. "my brains wiki"). */
    insightsTarget: string;
    /** Tapping a memo opens it in the app's editor or in Obsidian's own. */
    editMemosIn: 'whatchadoin' | 'obsidian';
}
const DEFAULT_SETTINGS: WcdSettings = {
    statePath: DEFAULT_STATE_PATH, aiConfig: null, memoFolder: 'whatchadoin_memo', aiFolder: 'whatchadoin_ai', journalFolder: 'whatchadoin_journal', insightsTarget: '', editMemosIn: 'whatchadoin',
};

/** A memo as the app lists it: metadata only, from Obsidian's cache (no file reads). */
interface MemoMeta { path: string; name: string; scopes: string[]; ctime: number; mtime: number }

/** A vault-relative folder without escaping the vault ('' = vault root). */
const cleanFolder = (input: string, fallback: string): string => {
    const p = normalizePath((input || '').trim() || fallback).replace(/^\/+|\/+$/g, '');
    return p === '/' || p.split('/').some((s) => s === '..' || s === '.') ? fallback : p;
};

/** Runs inside the iframe: exposes the host the app expects and relays calls to the plugin via postMessage. */
const SHIM = `<style>:root{--safe-top:0px;--safe-right:0px;--safe-bottom:0px;--safe-left:0px}</style><script>(function(){var p=window.parent,n=0,pend={},cbs=[],mcbs=[],ocbs=[],heldOpen=null;
function sub(list,cb){list.push(cb);return function(){var i=list.indexOf(cb);if(i>=0)list.splice(i,1);};}
function call(op,payload){return new Promise(function(res,rej){var id=++n;pend[id]={res:res,rej:rej};p.postMessage({wcd:1,id:id,op:op,payload:payload},'*');});}
window.addEventListener('message',function(e){if(e.source!==p)return;var d=e.data;if(!d||d.wcd!==1)return;
if(d.op==='change'){cbs.slice().forEach(function(f){f();});return;}
if(d.op==='theme'){window.__WHATCHADOIN_HOST__&&(window.__WHATCHADOIN_HOST__.obsidianTheme=d.payload);window.dispatchEvent(new Event('whatchadoin_host_theme'));return;}
if(d.op==='memosChanged'){mcbs.slice().forEach(function(f){f(d.payload);});return;}
if(d.op==='openMemo'){if(ocbs.length)ocbs.slice().forEach(function(f){f(d.payload);});else heldOpen=d.payload;return;}
var q=pend[d.id];if(!q)return;delete pend[d.id];if(d.ok)q.res(d.result);else q.rej(new Error(d.error));});
window.__WHATCHADOIN_HOST__={kind:'obsidian',
read:function(){return call('read');},write:function(j){return call('write',j);},
onChange:function(cb){cbs.push(cb);return function(){cbs=cbs.filter(function(f){return f!==cb;});};},
aiConfig:{get:function(){return call('aiGet');},set:function(j){return call('aiSet',j);}},
http:function(r){return call('http',r);},
memos:{list:function(){return call('memoList');},read:function(path){return call('memoRead',path);},
write:function(path,body){return call('memoWrite',{path:path,body:body});},
create:function(o){return call('memoCreate',o);},setScopes:function(path,scopes){return call('memoSetScopes',{path:path,scopes:scopes});},
unlink:function(path){return call('memoUnlink',path);},rename:function(path,name){return call('memoRename',{path:path,name:name});},
resolve:function(link,from){return call('memoResolve',{link:link,from:from});},open:function(path){return call('memoOpen',path);},
graph:function(path){return call('memoGraph',path);},pick:function(scopes){return call('memoPick',scopes);},
names:function(){return call('memoNames');},journal:function(o){return call('journalAppend',o);},journalPath:function(t){return call('journalPath',t);},config:function(){return call('memoConfig');},takeOpen:function(){return call('memoTakeOpen');},backupState:function(){return call('backupState');},
onChange:function(cb){return sub(mcbs,cb);},onOpen:function(cb){var u=sub(ocbs,cb);if(heldOpen){var h=heldOpen;heldOpen=null;cb(h);}return u;}}};
document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[href]');if(!a)return;var h=a.getAttribute('href')||'';if(/^(https?:|mailto:)/i.test(h)&&!a.target){a.target='_blank';a.rel='noopener noreferrer';}},true);})();</script>`;

/** A write must be a whole planner state; anything else (empty, truncated, other JSON) is refused so the file is never blanked. */
function isStateJson(json: unknown): boolean {
    if (typeof json !== 'string') return false;
    try {
        const p = JSON.parse(json);
        return !!p && typeof p === 'object' && typeof p.revision === 'number' && Array.isArray(p.routines);
    } catch {
        return false;
    }
}

/** A vault-relative path to a .json file, without escaping the vault. Returns the normalized path or null. */
export function cleanStatePath(input: string): string | null {
    const p = normalizePath((input || '').trim()).replace(/^\/+/, '');
    if (!p || !p.toLowerCase().endsWith('.json') || p.split('/').some((s) => s === '..' || s === '.')) return null;
    return p;
}

interface HttpRequest { url: string; method?: string; headers?: Record<string, string>; body?: string }

/** AI provider hosts the app may reach through the plugin; custom endpoints from the user's AI settings are added at call time. */
const AI_HOSTS = ['api.anthropic.com', 'api.openai.com', 'generativelanguage.googleapis.com', 'api.groq.com', 'openrouter.ai'];

/** Hosts of every `customEndpoint` in the saved AI settings (any nesting). */
function customHosts(aiConfig: string | null): string[] {
    const out: string[] = [];
    const walk = (v: unknown) => {
        if (!v || typeof v !== 'object') return;
        for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
            if (k === 'customEndpoint' && typeof x === 'string') {
                try { out.push(new URL(x).host); } catch { /* not a URL: ignore */ }
            } else walk(x);
        }
    };
    try { walk(JSON.parse(aiConfig || 'null')); } catch { /* unreadable: no custom hosts */ }
    return out;
}

/** The iframe's postMessage target: a srcdoc frame shares the plugin's origin; an opaque origin can only be addressed with '*'. */
const frameOrigin = () => (window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*');

const MEMO_OPS = ['memoList', 'memoRead', 'memoWrite', 'memoCreate', 'memoSetScopes', 'memoUnlink', 'memoRename',
    'memoResolve', 'memoOpen', 'memoGraph', 'memoPick', 'memoNames', 'memoConfig', 'memoTakeOpen', 'backupState', 'journalAppend', 'journalPath'] as const;
type BridgeOp = 'read' | 'write' | 'aiGet' | 'aiSet' | 'http' | (typeof MEMO_OPS)[number];
interface BridgeRequest { wcd: 1; id: number; op: BridgeOp; payload?: unknown }
const OPS = new Set<BridgeOp>(['read', 'write', 'aiGet', 'aiSet', 'http', ...MEMO_OPS]);

/** Obsidian's own fuzzy note picker; resolves with the chosen file, or null when dismissed. */
class NotePicker extends FuzzySuggestModal<TFile> {
    private chosen = false;
    constructor(app: App, private done: (f: TFile | null) => void) {
        super(app);
        this.setPlaceholder('Pick a note');
    }
    getItems() { return this.app.vault.getMarkdownFiles(); }
    getItemText(f: TFile) { return f.path.replace(/\.md$/, ''); }
    onChooseItem(f: TFile) { this.chosen = true; this.done(f); }
    onClose() {
        // Obsidian closes the modal before it reports the choice, so wait a tick before calling it a dismissal.
        window.setTimeout(() => { if (!this.chosen) this.done(null); }, 0);
    }
}

export default class WhatchadoinPlugin extends Plugin {
    settings: WcdSettings = { ...DEFAULT_SETTINGS };
    /** Last file content we wrote or observed; a differing read is an external change, an equal one is our echo. */
    private lastSeen: string | null = null;
    private changeListeners = new Set<() => void>();
    private conflictListeners = new Set<(names: string[]) => void>();
    /** mtime:size of the state file at the last poll; the file is re-read only when it changes. */
    private lastStatKey: string | null = null;
    private checking = false;
    private memoListeners = new Set<() => void>();
    private openMemoListeners = new Set<(path: string) => void>();
    private memoTimer: number | null = null;
    /** Markdown views showing a memo, with the "Back to Memo" button we added to them. */
    private backButtons = new Map<MarkdownView, HTMLElement>();

    get statePath(): string {
        return cleanStatePath(this.settings.statePath) ?? DEFAULT_STATE_PATH;
    }

    async onload() {
        this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<WcdSettings> | null) };
        this.registerView(VIEW_TYPE, (leaf) => new WhatchadoinView(leaf, this));
        this.addRibbonIcon('calendar-check', 'Open whatchadoin', () => void this.openView());
        this.addCommand({ id: 'open-whatchadoin', name: 'Open whatchadoin', callback: () => void this.openView() });
        this.addSettingTab(new WhatchadoinSettingTab(this.app, this));

        const onVault = (f: unknown) => {
            if (f instanceof TFile && f.path === this.statePath) void this.checkExternal();
        };
        this.registerEvent(this.app.vault.on('modify', onVault));
        this.registerEvent(this.app.vault.on('create', onVault));
        // iCloud-delivered changes do not always raise vault events, so poll too.
        this.registerInterval(window.setInterval(() => void this.checkExternal(), POLL_MS));

        // Memos: any note whose frontmatter has the memo key. Obsidian's cache tells us; the app is told to refresh.
        const memosMayHaveChanged = () => {
            if (this.memoTimer !== null) window.clearTimeout(this.memoTimer);
            this.memoTimer = window.setTimeout(() => {
                this.memoTimer = null;
                this.memoListeners.forEach((cb) => cb());
                this.refreshBackButtons();
            }, 250);
        };
        this.registerEvent(this.app.metadataCache.on('changed', memosMayHaveChanged));
        this.registerEvent(this.app.vault.on('rename', memosMayHaveChanged));
        this.registerEvent(this.app.vault.on('delete', memosMayHaveChanged));
        this.registerEvent(this.app.workspace.on('layout-change', () => this.refreshBackButtons()));
        this.registerEvent(this.app.workspace.on('file-open', () => this.refreshBackButtons()));
        this.app.workspace.onLayoutReady(() => this.refreshBackButtons());
        this.register(() => { this.backButtons.forEach((el) => el.remove()); this.backButtons.clear(); });

        this.addCommand({
            id: 'link-note-as-memo',
            name: 'Link this note as a memo',
            checkCallback: (checking) => {
                const f = this.app.workspace.getActiveFile();
                if (!f || f.extension !== 'md' || this.isMemo(f)) return false;
                if (!checking) void this.setScopes(f.path, ['life']).then(() => new Notice(`whatchadoin: "${f.basename}" is now a Life memo.`));
                return true;
            },
        });
    }

    /** Adds "Back to Memo" to every open note that is a memo, and removes it from notes that no longer are. */
    private refreshBackButtons() {
        const seen = new Set<MarkdownView>();
        this.app.workspace.getLeavesOfType('markdown').forEach((leaf) => {
            const view = leaf.view;
            if (!(view instanceof MarkdownView)) return;
            const file = view.file;
            if (!file || !this.isMemo(file)) return;
            seen.add(view);
            if (!this.backButtons.has(view)) {
                const el = view.addAction('calendar-check', 'Back to Memo', () => { if (view.file) void this.openMemoInApp(view.file.path); });
                this.backButtons.set(view, el);
            }
        });
        this.backButtons.forEach((el, view) => { if (!seen.has(view)) { el.remove(); this.backButtons.delete(view); } });
    }

    private async openMemoInApp(path: string) {
        await this.openView();
        // A freshly opened view loads the app first; it picks up the request once it listens.
        this.pendingOpen = path;
        this.openMemoListeners.forEach((cb) => cb(path));
    }

    /** Set by "Back to Memo" before the app was listening; handed over (once) when it asks. */
    pendingOpen: string | null = null;

    onMemosChanged(cb: () => void) {
        this.memoListeners.add(cb);
        return () => this.memoListeners.delete(cb);
    }

    onOpenMemo(cb: (path: string) => void) {
        this.openMemoListeners.add(cb);
        return () => this.openMemoListeners.delete(cb);
    }

    private isMemo(f: TFile): boolean {
        const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
        return !!fm && Object.prototype.hasOwnProperty.call(fm, MEMO_KEY);
    }

    private noteFile(path: unknown): TFile {
        const f = typeof path === 'string' ? this.app.vault.getAbstractFileByPath(path) : null;
        if (!(f instanceof TFile) || f.extension !== 'md') throw new Error('That note no longer exists.');
        return f;
    }

    /** A note the app may change: only memos (frontmatter key set). Any other vault note is read-only to the app (2026-12-07 audit). */
    private memoFile(path: unknown): TFile {
        const f = this.noteFile(path);
        if (!this.isMemo(f)) throw new Error(`"${f.basename}" is not a whatchadoin memo, so the app cannot change it.`);
        return f;
    }

    listMemos(): MemoMeta[] {
        return this.app.vault.getMarkdownFiles()
            .filter((f) => this.isMemo(f))
            .map((f) => ({
                path: f.path,
                name: f.basename,
                scopes: parseScopes(this.app.metadataCache.getFileCache(f)?.frontmatter?.[MEMO_KEY]),
                ctime: f.stat.ctime,
                mtime: f.stat.mtime,
            }));
    }

    async readMemo(path: unknown): Promise<string> {
        return splitFrontmatter(await this.app.vault.read(this.noteFile(path))).body;
    }

    /** Replaces the body only; the frontmatter block stays byte-identical (re-read inside the same atomic edit). */
    async writeMemo(req: unknown): Promise<void> {
        const r = req as { path?: unknown; body?: unknown };
        if (typeof r?.body !== 'string') throw new Error('Memo text must be a string.');
        const body = r.body;
        await this.app.vault.process(this.memoFile(r.path), (data) => splitFrontmatter(data).frontmatter + body);
    }

    async setScopes(path: unknown, scopes: unknown): Promise<void> {
        if (!Array.isArray(scopes)) throw new Error('Scopes must be a list.');
        const clean = parseScopes(scopes);
        await this.app.fileManager.processFrontMatter(this.noteFile(path), (fm) => { fm[MEMO_KEY] = clean; });
    }

    async setMemoScopes(path: unknown, scopes: unknown): Promise<void> {
        this.memoFile(path);
        await this.setScopes(path, scopes);
    }

    async unlinkMemo(path: unknown): Promise<void> {
        await this.app.fileManager.processFrontMatter(this.memoFile(path), (fm) => { delete fm[MEMO_KEY]; });
    }

    /** A new note in the memo folder (or a sub-folder of it), never overwriting an existing one. */
    async createMemo(req: unknown): Promise<string> {
        const r = (req ?? {}) as { name?: unknown; scopes?: unknown; body?: unknown; subfolder?: unknown };
        const parts = [cleanFolder(this.settings.memoFolder, DEFAULT_SETTINGS.memoFolder)];
        if (typeof r.subfolder === 'string') parts.push(...r.subfolder.split('/').map(safeNoteName));
        const dir = normalizePath(parts.filter(Boolean).join('/'));
        if (dir && !this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
        const base = safeNoteName(typeof r.name === 'string' ? r.name : '');
        let path = normalizePath(`${dir}/${base}.md`);
        for (let i = 2; this.app.vault.getAbstractFileByPath(path); i++) path = normalizePath(`${dir}/${base} ${i}.md`);
        // The frontmatter is written here, not via processFrontMatter: a body that itself starts with "---" must stay body.
        // JSON strings are valid YAML scalars, so any routine name is quoted safely.
        const scopes = parseScopes(Array.isArray(r.scopes) ? r.scopes : []);
        const fm = `---\n${MEMO_KEY}: [${scopes.map((x) => JSON.stringify(x)).join(', ')}]\n---\n`;
        const file = await this.app.vault.create(path, fm + (typeof r.body === 'string' ? r.body : ''));
        return file.path;
    }

    /** Renames the file in place; Obsidian updates every link to it (if the user's "update links" setting is on). */
    async renameMemo(req: unknown): Promise<string> {
        const r = req as { path?: unknown; name?: unknown };
        const f = this.memoFile(r?.path);
        const base = safeNoteName(typeof r?.name === 'string' ? r.name : '');
        if (base === f.basename) return f.path;
        const dir = f.parent && f.parent.path !== '/' ? `${f.parent.path}/` : '';
        const target = normalizePath(`${dir}${base}.md`);
        if (this.app.vault.getAbstractFileByPath(target)) throw new Error(`A note named "${base}" already exists there.`);
        await this.app.fileManager.renameFile(f, target);
        return target;
    }

    resolveLink(req: unknown): string | null {
        const r = req as { link?: unknown; from?: unknown };
        if (typeof r?.link !== 'string') return null;
        return this.app.metadataCache.getFirstLinkpathDest(r.link, typeof r.from === 'string' ? r.from : '')?.path ?? null;
    }

    async openNote(path: unknown): Promise<void> {
        await this.app.workspace.getLeaf('tab').openFile(this.noteFile(path));
    }

    /** Obsidian's local graph for one note, beside the app. */
    async openGraph(path: unknown): Promise<void> {
        const f = this.noteFile(path);
        // 'localgraph' is Obsidian's core view type; its state names the file it centres on.
        await this.app.workspace.getLeaf('split').setViewState({ type: 'localgraph', active: true, state: { file: f.path } });
    }

    pickNote(scopes: unknown): Promise<string | null> {
        return new Promise((resolve) => {
            new NotePicker(this.app, (f) => {
                if (!f) return resolve(null);
                if (scopes === null) return resolve(f.path); // a goal link: no memo frontmatter is written
                this.setScopes(f.path, Array.isArray(scopes) && scopes.length ? scopes : ['life'])
                    .then(() => resolve(f.path), () => resolve(null));
            }).open();
        });
    }

    noteNames(): Array<{ name: string; path: string }> {
        return this.app.vault.getMarkdownFiles().map((f) => ({ name: f.basename, path: f.path }));
    }

    memoConfig() {
        return {
            memoFolder: cleanFolder(this.settings.memoFolder, DEFAULT_SETTINGS.memoFolder),
            aiFolder: cleanFolder(this.settings.aiFolder, DEFAULT_SETTINGS.aiFolder),
            journalFolder: cleanFolder(this.settings.journalFolder, DEFAULT_SETTINGS.journalFolder),
            insightsTarget: this.settings.insightsTarget.trim(),
            editMemosIn: this.settings.editMemosIn,
        };
    }

    /** The month note's path in the journal folder (it may not exist yet). */
    journalPath(title: unknown): string {
        if (typeof title !== 'string' || !title.trim()) throw new Error('Journal title missing.');
        return normalizePath(`${cleanFolder(this.settings.journalFolder, DEFAULT_SETTINGS.journalFolder)}/${safeNoteName(title)}.md`);
    }

    /** Appends one entry to the month note, creating the folder and note (as a life memo, shared by every routine) when missing. Returns the path. */
    async appendJournal(req: unknown): Promise<string> {
        const r = (req ?? {}) as { title?: unknown; entry?: unknown };
        if (typeof r.entry !== 'string' || !r.entry.trim()) throw new Error('Journal entry is empty.');
        const entry = r.entry;
        const path = this.journalPath(r.title);
        const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
        if (dir && !this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
        const f = this.app.vault.getAbstractFileByPath(path);
        if (f instanceof TFile) await this.app.vault.process(f, (data) => appendEntry(data, entry));
        else if (f) throw new Error(`"${path}" is a folder, not a note.`);
        else await this.app.vault.create(path, newJournalNote(entry));
        return path;
    }

    takePendingOpen(): string | null {
        const p = this.pendingOpen;
        this.pendingOpen = null;
        return p;
    }

    /** A dated copy of the state file in a `backups` folder beside it; returns its path. */
    async backupState(): Promise<string> {
        const raw = await this.readState();
        if (raw === null) throw new Error('There is no data file to back up yet.');
        const base = this.statePath;
        const dir = normalizePath(`${base.includes('/') ? base.slice(0, base.lastIndexOf('/')) : ''}/backups`);
        if (!(await this.app.vault.adapter.exists(dir))) await this.app.vault.createFolder(dir);
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const path = normalizePath(`${dir}/routine-${stamp}.json`);
        await this.app.vault.create(path, raw);
        if ((await this.app.vault.adapter.read(path)) !== raw) throw new Error('Backup check failed: the copy differs.');
        return path;
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }

    /**
     * Called after the data-file setting changes. Moves the data so nothing is lost or duplicated:
     * copy → verify byte for byte → remove the old file. Never overwrites a file already at the new path
     * (then that file is used and the old one is left in place, with a notice). Open views reload.
     */
    async onStatePathChanged(from: string) {
        const to = this.statePath;
        const a = this.app.vault.adapter;
        try {
            if (from !== to && (await a.exists(from))) {
                if (await a.exists(to)) {
                    new Notice(`whatchadoin: ${to} already exists, so it is used as is. Your old file stays at ${from}; delete it once you have checked.`, 12_000);
                } else {
                    const raw = await a.read(from);
                    const dir = to.includes('/') ? to.slice(0, to.lastIndexOf('/')) : '';
                    if (dir && !(await a.exists(dir))) await a.mkdir(dir);
                    await a.write(to, raw);
                    if ((await a.read(to)) !== raw) throw new Error('the copy differs from the original; nothing was removed');
                    await a.remove(from);
                    const oldDir = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '';
                    // Tidy: drop the old folder only if the move left it completely empty.
                    // Recursive is safe: the folder was just checked empty. Non-recursive rmdir fails on iCloud (EISDIR).
                    if (oldDir) await a.list(oldDir).then((l) => (l.files.length || l.folders.length ? undefined : a.rmdir(oldDir, true))).catch(() => undefined);
                    new Notice(`whatchadoin: data moved to ${to}.`);
                }
            }
        } catch (err) {
            // Data stays at the old path: point the setting back so the app never opens an empty planner.
            this.settings.statePath = from;
            await this.saveSettings();
            new Notice(`whatchadoin: could not move the data file (${err instanceof Error ? err.message : String(err)}). Kept ${from}.`, 12_000);
        }
        this.lastSeen = null;
        this.lastStatKey = null;
        this.changeListeners.forEach((cb) => cb());
    }

    async openView() {
        const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
        const leaf = existing ?? this.app.workspace.getLeaf('tab');
        if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: true });
        this.app.workspace.revealLeaf(leaf);
        this.app.workspace.setActiveLeaf(leaf, { focus: true });
    }

    /** The state file as Obsidian knows it (Vault API), or null when it does not exist yet. */
    private stateFile(): TFile | null {
        const f = this.app.vault.getAbstractFileByPath(this.statePath);
        return f instanceof TFile ? f : null;
    }

    async readState(): Promise<string | null> {
        const f = this.stateFile();
        // vault.read (not cachedRead): always the bytes on disk, so a change iCloud just delivered is seen.
        const a = this.app.vault.adapter;
        // Fallback: a file iCloud just delivered can exist on disk before Obsidian indexes it.
        const raw = f ? await this.app.vault.read(f) : (await a.exists(this.statePath)) ? await a.read(this.statePath) : null;
        this.lastSeen = raw;
        return raw;
    }

    async writeState(json: string): Promise<void> {
        if (!isStateJson(json)) throw new Error('Refusing to write: payload is not a whatchadoin state (needs revision and routines).');
        const expected = this.lastSeen; // the file as the app last read or wrote it
        this.lastSeen = json;
        const existing = this.stateFile();
        if (existing) {
            // Last guard against stale overwrites: if another writer (MCP, another device via iCloud) changed the file
            // since the app read it, refuse; the app then adopts the newer file and keeps its own edit as a backup.
            await this.app.vault.process(existing, (current) => {
                if (expected !== null && current !== expected && current !== json) {
                    this.lastSeen = current;
                    throw new Error('The data file changed since it was read; not overwriting it.');
                }
                return json;
            });
            return;
        }
        const path = this.statePath;
        if (await this.app.vault.adapter.exists(path)) {
            // On disk but not yet in Obsidian's index (fresh iCloud delivery): write it directly this once.
            await this.app.vault.adapter.write(path, json);
            return;
        }
        const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
        if (dir && !this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
        await this.app.vault.create(path, json);
    }

    async getAIConfig(): Promise<string | null> {
        return this.settings.aiConfig;
    }

    async setAIConfig(json: unknown): Promise<void> {
        if (typeof json !== 'string') throw new Error('AI settings must be a JSON string.');
        JSON.parse(json); // refuse junk
        this.settings.aiConfig = json;
        await this.saveSettings();
    }

    /** HTTP on behalf of the app (AI providers). requestUrl is not subject to CORS on desktop or mobile. */
    async http(req: unknown): Promise<{ status: number; headers: Record<string, string>; text: string }> {
        const r = req as HttpRequest;
        let url: URL;
        try { url = new URL(typeof r?.url === 'string' ? r.url : ''); } catch { throw new Error('Invalid URL.'); }
        if (url.protocol !== 'https:') throw new Error('Only https:// requests are allowed.');
        if (![...AI_HOSTS, ...customHosts(this.settings.aiConfig)].includes(url.host)) {
            throw new Error(`${url.host} is not an AI provider in your settings.`);
        }
        const method = (r.method || 'GET').toUpperCase();
        if (method !== 'GET' && method !== 'POST') throw new Error('Only GET and POST are allowed.');
        const res = await requestUrl({
            url: url.toString(),
            method,
            headers: r.headers,
            body: r.body,
            throw: false,
        });
        return { status: res.status, headers: res.headers ?? {}, text: res.text };
    }

    /**
     * Adapter (not Vault API) on purpose: iCloud drops conflict copies and edits from other devices
     * straight onto disk, and Obsidian's file index can miss or lag them. Read-only use.
     */
    async listConflicts(): Promise<string[]> {
        const a = this.app.vault.adapter;
        const base = this.statePath;
        const dir = base.includes('/') ? base.slice(0, base.lastIndexOf('/')) : '';
        if (dir && !(await a.exists(dir))) return [];
        const { files } = await a.list(dir || '/');
        return files
            .map((f) => normalizePath(f))
            .filter((f) => f !== base && !f.endsWith('.tmp') && CONFLICT_RE.test(f.slice(f.lastIndexOf('/') + 1)))
            .map((f) => f.slice(f.lastIndexOf('/') + 1));
    }

    onChange(cb: () => void) {
        this.changeListeners.add(cb);
        return () => this.changeListeners.delete(cb);
    }

    onConflicts(cb: (names: string[]) => void) {
        this.conflictListeners.add(cb);
        return () => this.conflictListeners.delete(cb);
    }

    private async checkExternal() {
        if (this.changeListeners.size === 0 || this.checking) return;
        this.checking = true;
        try {
            // Adapter stat on purpose (read-only): changes synced in by iCloud do not always reach Obsidian's index.
            const a = this.app.vault.adapter;
            const path = this.statePath;
            const st = await a.stat(path);
            const key = st ? `${st.mtime}:${st.size}` : null;
            if (key !== this.lastStatKey) {
                this.lastStatKey = key;
                const raw = st ? await a.read(path) : null;
                if (raw !== this.lastSeen) {
                    this.lastSeen = raw;
                    this.changeListeners.forEach((cb) => cb());
                }
            }
            const conflicts = await this.listConflicts();
            this.conflictListeners.forEach((cb) => cb(conflicts));
        } catch (err) {
            console.error('whatchadoin: change check failed', err);
        } finally {
            this.checking = false;
        }
    }
}

class WhatchadoinView extends ItemView {
    private frame: HTMLIFrameElement | null = null;
    private cleanups: Array<() => void> = [];

    constructor(leaf: WorkspaceLeaf, private plugin: WhatchadoinPlugin) {
        super(leaf);
    }

    getViewType() { return VIEW_TYPE; }
    getDisplayText() { return 'whatchadoin'; }
    getIcon() { return 'calendar-check'; }

    async onOpen() {
        const root = this.contentEl;
        root.empty();
        const banner = root.createDiv({ cls: 'wcd-banner' });
        banner.hide();
        const setBanner = (msg: string | null) => (msg ? (banner.setText(msg), banner.show()) : banner.hide());

        const missing = (await this.plugin.readState()) === null;
        if (missing) setBanner(`${this.plugin.statePath} does not exist yet. It is created when you make the first change in the app.`);

        const frame = root.createEl('iframe', { cls: 'wcd-frame' });
        frame.srcdoc = __WCD_APP_HTML__.replace(/<head[^>]*>/i, (m) => m + SHIM);
        this.frame = frame;

        // Obsidian owns the notch and home-bar insets; on mobile its floating navbar also overlaps
        // the bottom of the view. Reserve exactly that overlap so the app's tab bar stays visible.
        const fit = () => {
            const nav = document.querySelector<HTMLElement>('.mobile-navbar');
            let overlap = 0;
            if (nav && nav.offsetParent !== null) {
                const r = root.getBoundingClientRect();
                const n = nav.getBoundingClientRect();
                if (n.height > 0 && n.top < r.bottom && n.bottom > r.top) overlap = Math.ceil(r.bottom - n.top);
            }
            root.style.paddingBottom = overlap > 0 ? `${overlap}px` : '';
        };
        const ro = new ResizeObserver(fit);
        ro.observe(document.body);
        ro.observe(root);
        window.addEventListener('resize', fit);
        this.cleanups.push(() => { ro.disconnect(); window.removeEventListener('resize', fit); });
        fit();

        const onMessage = (e: MessageEvent) => {
            // Same window AND same origin: if anything ever navigated the frame to another site, that page is refused.
            if (e.source !== frame.contentWindow || (frameOrigin() !== '*' && e.origin !== frameOrigin())) return;
            const d = e.data as BridgeRequest;
            if (!d || d.wcd !== 1 || !OPS.has(d.op)) return;
            void this.handle(d, setBanner);
        };
        window.addEventListener('message', onMessage);
        this.cleanups.push(() => window.removeEventListener('message', onMessage));
        this.cleanups.push(this.plugin.onChange(() => frame.contentWindow?.postMessage({ wcd: 1, op: 'change' }, frameOrigin())));
        this.cleanups.push(this.plugin.onMemosChanged(() => frame.contentWindow?.postMessage({ wcd: 1, op: 'memosChanged' }, frameOrigin())));
        // Before the frame has loaded, a message would be lost: the request then stays pending and the app takes it on start.
        let loaded = false;
        // The app's "System" theme follows Obsidian's light/dark (not the OS), on load and whenever it changes.
        const sendTheme = () => frame.contentWindow?.postMessage({ wcd: 1, op: 'theme', payload: document.body.classList.contains('theme-light') ? 'light' : 'dark' }, frameOrigin());
        frame.addEventListener('load', () => { loaded = true; sendTheme(); }, { once: true });
        const themeRef = this.app.workspace.on('css-change', sendTheme);
        this.cleanups.push(() => this.app.workspace.offref(themeRef));
        this.cleanups.push(this.plugin.onOpenMemo((path) => {
            if (!loaded) return;
            this.plugin.pendingOpen = null;
            frame.contentWindow?.postMessage({ wcd: 1, op: 'openMemo', payload: path }, frameOrigin());
        }));
        this.cleanups.push(
            this.plugin.onConflicts((names) => {
                if (names.length) setBanner(`iCloud conflict copy next to the state file: ${names.join(', ')}. Merge or delete it.`);
            })
        );
        const names = await this.plugin.listConflicts();
        if (names.length) {
            setBanner(`iCloud conflict copy next to the state file: ${names.join(', ')}. Merge or delete it.`);
            new Notice(`whatchadoin: conflict copy found (${names.join(', ')})`);
        }
    }

    async onClose() {
        this.cleanups.forEach((c) => c());
        this.cleanups = [];
        this.frame = null;
    }

    private async handle(req: BridgeRequest, setBanner: (m: string | null) => void) {
        const reply = (m: { ok: boolean; result?: unknown; error?: string }) =>
            this.frame?.contentWindow?.postMessage({ wcd: 1, id: req.id, ...m }, frameOrigin());
        try {
            let result: unknown = null;
            switch (req.op) {
                case 'read': result = await this.plugin.readState(); break;
                case 'write':
                    await this.plugin.writeState(typeof req.payload === 'string' ? req.payload : '');
                    setBanner(null);
                    break;
                case 'aiGet': result = await this.plugin.getAIConfig(); break;
                case 'aiSet': await this.plugin.setAIConfig(req.payload); break;
                case 'http': result = await this.plugin.http(req.payload); break;
                case 'memoList': result = this.plugin.listMemos(); break;
                case 'memoRead': result = await this.plugin.readMemo(req.payload); break;
                case 'memoWrite': await this.plugin.writeMemo(req.payload); break;
                case 'memoCreate': result = await this.plugin.createMemo(req.payload); break;
                case 'memoSetScopes': {
                    const r = req.payload as { path?: unknown; scopes?: unknown };
                    // From the app: only an existing memo's scopes. Making a note a memo goes through Obsidian's own picker or command.
                    await this.plugin.setMemoScopes(r?.path, r?.scopes);
                    break;
                }
                case 'memoUnlink': await this.plugin.unlinkMemo(req.payload); break;
                case 'memoRename': result = await this.plugin.renameMemo(req.payload); break;
                case 'memoResolve': result = this.plugin.resolveLink(req.payload); break;
                case 'memoOpen': await this.plugin.openNote(req.payload); break;
                case 'memoGraph': await this.plugin.openGraph(req.payload); break;
                case 'memoPick': result = await this.plugin.pickNote(req.payload); break;
                case 'memoNames': result = this.plugin.noteNames(); break;
                case 'memoConfig': result = this.plugin.memoConfig(); break;
                case 'memoTakeOpen': result = this.plugin.takePendingOpen(); break;
                case 'backupState': result = await this.plugin.backupState(); break;
                case 'journalAppend': result = await this.plugin.appendJournal(req.payload); break;
                case 'journalPath': {
                    const p = this.plugin.journalPath(req.payload);
                    result = this.app.vault.getAbstractFileByPath(p) instanceof TFile ? p : null;
                    break;
                }
            }
            reply({ ok: true, result });
        } catch (err) {
            reply({ ok: false, error: err instanceof Error ? err.message : String(err) });
        }
    }
}

class WhatchadoinSettingTab extends PluginSettingTab {
    constructor(app: App, private plugin: WhatchadoinPlugin) {
        super(app, plugin);
    }

    display(): void {
        const { containerEl } = this;
        containerEl.empty();

        new Setting(containerEl)
            .setName('Planner data file')
            .setDesc(`Where your planner data lives (vault-relative .json path), e.g. inside your knowledge base: wiki/whatchadoin/routine.json. Changing it moves the file safely (copy, verify, then remove the old one). Default: ${DEFAULT_STATE_PATH}. The MCP server started with --vault follows this setting.`)
            .addText((t) =>
                t.setPlaceholder(DEFAULT_STATE_PATH)
                    .setValue(this.plugin.settings.statePath)
                    .then((t) => {
                        // Applied when the field loses focus, not on every keystroke.
                        t.inputEl.addEventListener('change', async () => {
                            const clean = cleanStatePath(t.getValue() || DEFAULT_STATE_PATH);
                            if (!clean) {
                                new Notice('whatchadoin: the data file must be a vault-relative path ending in .json.');
                                t.setValue(this.plugin.settings.statePath);
                                return;
                            }
                            const from = this.plugin.statePath;
                            if (clean === from) return;
                            this.plugin.settings.statePath = clean;
                            await this.plugin.saveSettings();
                            await this.plugin.onStatePathChanged(from);
                            t.setValue(this.plugin.settings.statePath);
                        });
                    })
            );

        const folderSetting = (name: string, desc: string, key: 'memoFolder' | 'aiFolder' | 'journalFolder') =>
            new Setting(containerEl).setName(name).setDesc(desc).addText((t) =>
                t.setPlaceholder(DEFAULT_SETTINGS[key]).setValue(this.plugin.settings[key]).then((t) => {
                    t.inputEl.addEventListener('change', async () => {
                        this.plugin.settings[key] = cleanFolder(t.getValue(), DEFAULT_SETTINGS[key]);
                        t.setValue(this.plugin.settings[key]);
                        await this.plugin.saveSettings();
                    });
                })
            );
        folderSetting('Memo folder', 'New memos ("+ Life memo", "+ Routine memo") are created here. Any note anywhere becomes a memo by adding whatchadoin-memo to its frontmatter.', 'memoFolder');
        folderSetting('AI folder', 'Where the assistant leaves captures and proposals for you to review.', 'aiFolder');
        folderSetting('Journal folder', 'The Daily Gist journal appends every entry to one note per month here ("Journal — December 2026"). Edit those notes freely.', 'journalFolder');

        new Setting(containerEl)
            .setName('Save journal insights to')
            .setDesc('When you ask the assistant to make sense of a month\'s journal, it saves the lessons here. Write it in your words, e.g. "my wiki/lessons folder" or "a proposal in the AI folder". Empty: it asks you each time.')
            .addTextArea((t) =>
                t.setPlaceholder('e.g. a proposal in the AI folder').setValue(this.plugin.settings.insightsTarget).then((t) => {
                    t.inputEl.rows = 2;
                    t.inputEl.addEventListener('change', async () => {
                        this.plugin.settings.insightsTarget = t.getValue().trim();
                        await this.plugin.saveSettings();
                    });
                })
            );

        new Setting(containerEl)
            .setName('Edit memos in')
            .setDesc('Tapping a memo opens it in the whatchadoin editor, or in Obsidian\'s own editor.')
            .addDropdown((d) =>
                d.addOption('whatchadoin', 'whatchadoin').addOption('obsidian', 'Obsidian')
                    .setValue(this.plugin.settings.editMemosIn)
                    .onChange(async (v) => {
                        this.plugin.settings.editMemosIn = v === 'obsidian' ? 'obsidian' : 'whatchadoin';
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName('AI assistant keys')
            .setDesc('Provider and API key are set inside the app (Settings → AI). They are saved in this plugin\'s data.json, which syncs with your vault but is never written into the planner data file. Keep .obsidian/plugins out of git (and out of any public sync).');

        new Setting(containerEl)
            .setName('Forget AI keys on this vault')
            .setDesc('Removes every saved AI profile and key from this plugin\'s data.json.')
            .addButton((b) =>
                b.setButtonText('Forget keys').setWarning().onClick(async () => {
                    this.plugin.settings.aiConfig = null;
                    await this.plugin.saveSettings();
                    new Notice('whatchadoin: AI keys removed. Reopen the whatchadoin tab.');
                })
            );
    }
}

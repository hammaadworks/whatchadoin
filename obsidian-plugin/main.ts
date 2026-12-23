import { App, FuzzySuggestModal, ItemView, MarkdownView, Notice, Plugin, PluginSettingTab, Setting, TFile, TFolder, WorkspaceLeaf, moment, normalizePath, requestUrl } from 'obsidian';
import { MEMO_KEY, memoFrontmatter, parseScopes, safeNoteName, splitFrontmatter } from '../src/services/memoScope';
import { appendEntry } from '../src/utils/journal';
import { CONFIG_FILES, JOURNAL_HEADING, appendToJournalSection, dailyNotePath, fillDailyTemplate, holdsJournal, readDailyNotes, type DailyNotesSettings, type ObsidianConfigFiles } from '../src/utils/dailyNotes';
import { localDate } from '../src/utils/momentFormat';
import { DEFAULT_DAY_FORMAT, DEFAULT_MONTH_FORMAT, JOURNAL_GOES_TO_LABEL, checkNameFormat, destinationNotice, journalDestinationKey, journalGoesToOf, journalNotesConfig, journalWritePath, legacyDestinationKey, journalFolders, readJournalNotes, safePastFolders, sharedTokensOnly, withPastFormat, type JournalGoesTo, type JournalNotesConfig, type JournalRead, type NoteKind } from '../src/utils/journalNotes';
import { DEFAULT_STATE_PATH, FOLDER_KINDS, FOLDER_SETTING, LEGACY_STATE_PATH, LEGACY_VAULT_FOLDERS, VAULT_FOLDERS, cleanVaultFolder, legacyFolderPins, resolveStatePath, type VaultFolderKind } from '../src/utils/vaultFolders';
import { todayYmd } from '../src/utils/localDate';
import { stateJsonProblem } from '../src/utils/stateShape';
import { NoteWriteEngine, cleanVaultPath, foldPath, isInside, type AgentMode, type VaultIO } from './agentVault';
import { inJournal } from '../src/utils/vaultPath';

/** The whole app (one HTML file), embedded at build time so a release is just main.js + manifest.json + styles.css. */
declare const __WCD_APP_HTML__: string;

const VIEW_TYPE = 'whatchadoin-view';
const POLL_MS = 5_000;
const CONFLICT_RE = /^routine [^/]*\.json$|conflict/i;

/**
 * Stored in the plugin's own data.json (`.obsidian/plugins/whatchadoin/data.json`), never in routine.json.
 * `aiConfig` holds the assistant's provider profiles, API keys included, as the app's JSON string.
 */
interface WcdSettings {
    statePath: string;
    aiConfig: string | null;
    /** Where "+ Life memo" / "+ Routine memo" create notes (vault-relative folder; default whatchadoin/memo, D146). */
    memoFolder: string;
    /** Where whatchadoin_ai drops captures, proposals and its change log (default whatchadoin/ai, D146). */
    aiFolder: string;
    /** Where the journal's month and day notes live (default whatchadoin/journal, D146), section 38. */
    journalFolder: string;
    /**
     * "Journal goes to" (D145): one note per month (null = this default), one note per day, or Obsidian's daily notes.
     * 'daily' is what D135 builds stored for "Your daily notes" and reads as 'daily-notes'.
     */
    journalGoesTo: JournalGoesTo | 'daily' | null;
    /** Name formats (moment tokens) of the month and day notes in the journal folder (D145). */
    journalMonthFormat: string;
    journalDayFormat: string;
    /** Name formats used before, newest first, so their notes are still read after a change. */
    journalPastFormats?: { month?: string[]; day?: string[] };
    /** Journal folders used before, newest first: still read, and private like the current one (D148). */
    journalPastFolders?: string[];
    /** Obsidian's moment locale, saved on load so the MCP server knows whether month and day names in the date format are English. */
    momentLocale?: string;
    /** Obsidian's config folder (`.obsidian` unless the vault renamed it), saved on load for the MCP server. */
    configDir?: string;
    /** Where the last journal entry went (mode, folder, name format), so the first one after a change says where entries go now (D141, D145). */
    lastJournalTarget?: string;
    /** What D135-D144 builds stored instead ('daily' | 'month'): read once to compare, then replaced by lastJournalTarget. */
    lastJournalMode?: 'daily' | 'month';
    /** Told to the assistant: where to save what it distils from the journal (free text, e.g. "my brains wiki"). */
    insightsTarget: string;
    /** Tapping a memo opens it in the app's editor or in Obsidian's own. */
    editMemosIn: 'whatchadoin' | 'obsidian';
    /** whatchadoin_ai's name in the UI and its prompt (R1). */
    aiName: string;
    /** D19/D20: Safe (default) writes only in the AI folder; Direct edits notes with a change log + Undo. */
    aiMode: AgentMode;
    /** D46: OFF = agents see a private memo's name, never its text. Default ON. */
    agentsReadPrivateMemos: boolean;
    /** Extra instructions typed in the app's AI settings. */
    aiCustomInstructions: string;
    /** D18/R1: vault paths whose text goes into whatchadoin_ai's prompt. null = auto-detect AGENTS.md, then CLAUDE.md. */
    instructionFiles: string[] | null;
    /** Readable, never writable by whatchadoin_ai, in both modes (his vault: raw). */
    readOnlyFolders: string[];
}
const DEFAULT_SETTINGS: WcdSettings = {
    statePath: DEFAULT_STATE_PATH, aiConfig: null, memoFolder: VAULT_FOLDERS.memo, aiFolder: VAULT_FOLDERS.ai, journalFolder: VAULT_FOLDERS.journal,
    journalGoesTo: null, journalMonthFormat: DEFAULT_MONTH_FORMAT, journalDayFormat: DEFAULT_DAY_FORMAT, insightsTarget: '', editMemosIn: 'whatchadoin',
    aiName: 'whatchadoin_ai', aiMode: 'safe', agentsReadPrivateMemos: true, aiCustomInstructions: '', instructionFiles: null, readOnlyFolders: [],
};
/** Instruction files: at most this many, each cut at this many characters (the prompt says where it was cut). */
const MAX_INSTRUCTION_FILES = 5;
const MAX_INSTRUCTION_CHARS = 20_000;
const AUTO_INSTRUCTIONS = ['AGENTS.md', 'CLAUDE.md'];

/** A memo as the app lists it: metadata only, from Obsidian's cache (no file reads). */
interface MemoMeta { path: string; name: string; scopes: string[]; ctime: number; mtime: number }

/** A vault-relative folder without escaping the vault ('' = vault root). */
const cleanFolder = (input: string, fallback: string): string => cleanVaultFolder(normalizePath((input || '').trim() || fallback), fallback);

/**
 * whatchadoin's own month and day notes are named in English whatever Obsidian's language (moment's "en"), limited to
 * the tokens the MCP server formats too, so the plugin and the MCP always name the same note (D145, D148). Obsidian's
 * daily notes keep the user's language: those are Obsidian's names, not ours.
 */
const journalFormatter = sharedTokensOnly((d, f) => moment(d).locale('en').format(f));

/** Folder part of a vault path ('' at the vault root) and the file name part. */
const parentDir = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1);

/** Runs inside the iframe: exposes the host the app expects and relays calls to the plugin via postMessage. */
const SHIM = `<style>:root{--safe-top:0px;--safe-right:0px;--safe-bottom:0px;--safe-left:0px}</style><script>(function(){var p=window.parent,n=0,pend={},cbs=[],mcbs=[],ocbs=[],acbs=[],heldOpen=null;
function sub(list,cb){list.push(cb);return function(){var i=list.indexOf(cb);if(i>=0)list.splice(i,1);};}
function call(op,payload){return new Promise(function(res,rej){var id=++n;pend[id]={res:res,rej:rej};p.postMessage({wcd:1,id:id,op:op,payload:payload},'*');});}
window.addEventListener('message',function(e){if(e.source!==p)return;var d=e.data;if(!d||d.wcd!==1)return;
if(d.op==='change'){cbs.slice().forEach(function(f){f();});return;}
if(d.op==='theme'){window.__WHATCHADOIN_HOST__&&(window.__WHATCHADOIN_HOST__.obsidianTheme=d.payload);window.dispatchEvent(new Event('whatchadoin_host_theme'));return;}
if(d.op==='memosChanged'){mcbs.slice().forEach(function(f){f(d.payload);});return;}
if(d.op==='agentChanged'){acbs.slice().forEach(function(f){f();});return;}
if(d.op==='openMemo'){if(ocbs.length)ocbs.slice().forEach(function(f){f(d.payload);});else heldOpen=d.payload;return;}
var q=pend[d.id];if(!q)return;delete pend[d.id];if(d.ok)q.res(d.result);else q.rej(new Error(d.error));});
window.__WHATCHADOIN_HOST__={kind:'obsidian',
read:function(){return call('read');},write:function(j){return call('write',j);},
onChange:function(cb){cbs.push(cb);return function(){cbs=cbs.filter(function(f){return f!==cb;});};},
aiConfig:{get:function(){return call('aiGet');},set:function(j){return call('aiSet',j);}},
http:function(r){return call('http',r);},
agent:{get:function(){return call('agentGet');},set:function(x){return call('agentSet',x);},onChange:function(cb){return sub(acbs,cb);}},
vault:{instructions:function(){return call('vaultInstructions');},search:function(r){return call('vaultSearch',r);},read:function(r){return call('vaultRead',r);},
list:function(r){return call('vaultList',r);},backlinks:function(r){return call('vaultBacklinks',r);},changed:function(r){return call('vaultChanged',r);},changedCount:function(r){return call('vaultChangedCount',r);},
write:function(r){return call('vaultWrite',r);},capture:function(r){return call('vaultCapture',r);},undo:function(id){return call('vaultUndo',id);}},
memos:{list:function(){return call('memoList');},read:function(path){return call('memoRead',path);},
write:function(path,body){return call('memoWrite',{path:path,body:body});},
create:function(o){return call('memoCreate',o);},setScopes:function(path,scopes){return call('memoSetScopes',{path:path,scopes:scopes});},
unlink:function(path){return call('memoUnlink',path);},rename:function(path,name){return call('memoRename',{path:path,name:name});},
resolve:function(link,from){return call('memoResolve',{link:link,from:from});},open:function(path){return call('memoOpen',path);},
graph:function(path){return call('memoGraph',path);},pick:function(scopes){return call('memoPick',scopes);},
names:function(){return call('memoNames');},journal:function(o){return call('journalAppend',o);},journalRead:function(r){return call('journalRead',r);},journalTarget:function(d){return call('journalTarget',d);},journalSetup:function(){return call('journalSetup');},journalSetMode:function(m){return call('journalSetMode',m);},config:function(){return call('memoConfig');},takeOpen:function(){return call('memoTakeOpen');},backupState:function(){return call('backupState');},
onChange:function(cb){return sub(mcbs,cb);},onOpen:function(cb){var u=sub(ocbs,cb);if(heldOpen){var h=heldOpen;heldOpen=null;cb(h);}return u;}}};
document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[href]');if(!a)return;var h=a.getAttribute('href')||'';if(/^(https?:|mailto:)/i.test(h)&&!a.target){a.target='_blank';a.rel='noopener noreferrer';}},true);})();</script>`;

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
    'memoResolve', 'memoOpen', 'memoGraph', 'memoPick', 'memoNames', 'memoConfig', 'memoTakeOpen', 'backupState', 'journalAppend', 'journalRead', 'journalTarget', 'journalSetup', 'journalSetMode'] as const;
/** whatchadoin_ai: its settings and its vault tools (rules enforced in the plugin: agentVault.ts, D19-D21, D46). */
const AGENT_OPS = ['agentGet', 'agentSet', 'vaultInstructions', 'vaultSearch', 'vaultRead', 'vaultList', 'vaultBacklinks', 'vaultChanged', 'vaultChangedCount', 'vaultWrite', 'vaultCapture', 'vaultUndo'] as const;
type BridgeOp = 'read' | 'write' | 'aiGet' | 'aiSet' | 'http' | (typeof MEMO_OPS)[number] | (typeof AGENT_OPS)[number];
interface BridgeRequest { wcd: 1; id: number; op: BridgeOp; payload?: unknown }
const OPS = new Set<BridgeOp>(['read', 'write', 'aiGet', 'aiSet', 'http', ...MEMO_OPS, ...AGENT_OPS]);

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
    private agentListeners = new Set<() => void>();
    /** Open settings tab, so a flip from the app or the command palette shows there at once. */
    settingTab: WhatchadoinSettingTab | null = null;
    /** whatchadoin_ai's note writes (Safe/Direct, read-only folders, change log + Undo): agentVault.ts. */
    readonly notes = new NoteWriteEngine(this.vaultIO(), () => ({
        mode: this.settings.aiMode, aiFolder: this.aiFolder, readOnlyFolders: this.settings.readOnlyFolders,
    }));

    get statePath(): string {
        return cleanStatePath(this.settings.statePath) ?? DEFAULT_STATE_PATH;
    }

    /**
     * The saved settings over the defaults. A folder setting absent from data.json whose pre-D146 folder exists
     * (whatchadoin_ai, whatchadoin_memo, whatchadoin_journal) is pinned to that folder and saved, so an existing install
     * keeps its notes where they are and the MCP reads the same; otherwise the new whatchadoin/… default applies.
     */
    async loadSettings() {
        const saved = ((await this.loadData()) ?? null) as Partial<WcdSettings> | null;
        const present = new Set<string>();
        for (const kind of FOLDER_KINDS) {
            const legacy = LEGACY_VAULT_FOLDERS[kind];
            if (this.app.vault.getAbstractFileByPath(legacy) instanceof TFolder || await this.app.vault.adapter.exists(legacy).catch(() => false)) present.add(legacy);
        }
        const pins: Record<string, string> = legacyFolderPins(saved as Record<string, unknown> | null, (f) => present.has(f));
        // D149: an install from before keeps its data file at the old default (written explicitly, so the MCP agrees).
        const legacyData = this.app.vault.getAbstractFileByPath(LEGACY_STATE_PATH) instanceof TFile || await this.app.vault.adapter.exists(LEGACY_STATE_PATH).catch(() => false);
        const statePath = resolveStatePath(saved as Record<string, unknown> | null, (f) => f === LEGACY_STATE_PATH && legacyData);
        if (statePath !== saved?.statePath) pins.statePath = statePath; // absent, empty or unusable: write the resolved path, so the MCP agrees
        this.settings = { ...DEFAULT_SETTINGS, ...saved, ...pins };
        const locale = moment.locale();
        const configDir = this.app.vault.configDir;
        if (Object.keys(pins).length || (locale && locale !== this.settings.momentLocale) || configDir !== this.settings.configDir) {
            this.settings.momentLocale = locale || this.settings.momentLocale;
            this.settings.configDir = configDir;
            await this.saveSettings();
        }
    }

    async onload() {
        await this.loadSettings();
        this.registerView(VIEW_TYPE, (leaf) => new WhatchadoinView(leaf, this));
        this.addRibbonIcon('calendar-check', 'Open whatchadoin', () => void this.openView());
        this.addCommand({ id: 'open-whatchadoin', name: 'Open whatchadoin', callback: () => void this.openView() });
        this.settingTab = new WhatchadoinSettingTab(this.app, this);
        this.addSettingTab(this.settingTab);
        this.addCommand({
            id: 'toggle-private-memos', name: 'Toggle agent access to private memos',
            callback: async () => {
                const s = await this.setAgent({ agentsReadPrivateMemos: !this.settings.agentsReadPrivateMemos });
                new Notice(`whatchadoin: agents ${s.agentsReadPrivateMemos ? 'can read' : 'can no longer read'} private memos.`);
            },
        });
        this.addCommand({
            id: 'toggle-ai-mode', name: 'Switch whatchadoin_ai between Safe and Direct mode',
            callback: async () => {
                const s = await this.setAgent({ mode: this.settings.aiMode === 'safe' ? 'direct' : 'safe' });
                new Notice(`whatchadoin: ${s.name} is in ${s.mode === 'safe' ? 'Safe mode (writes only in its folder)' : 'Direct mode (edits notes, with Undo)'}.`);
            },
        });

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

    /**
     * A new note in the memo folder (or a sub-folder of it), never overwriting an existing one. `base: 'ai'`: in the AI
     * folder instead (the web app's AI memos moving to the vault, D148).
     */
    async createMemo(req: unknown): Promise<string> {
        const r = (req ?? {}) as { name?: unknown; scopes?: unknown; body?: unknown; subfolder?: unknown; base?: unknown };
        const parts = [this.folder(r.base === 'ai' ? 'ai' : 'memo')];
        if (typeof r.subfolder === 'string') parts.push(...r.subfolder.split('/').map(safeNoteName));
        const dir = normalizePath(parts.filter(Boolean).join('/'));
        if (dir) await this.ensureFolders(`${dir}/x`); // the default memo folder is nested (whatchadoin/memo, D146)
        const base = safeNoteName(typeof r.name === 'string' ? r.name : '');
        let path = normalizePath(`${dir}/${base}.md`);
        for (let i = 2; this.app.vault.getAbstractFileByPath(path); i++) path = normalizePath(`${dir}/${base} ${i}.md`);
        // The frontmatter is written here, not via processFrontMatter: a body that itself starts with "---" must stay body.
        const fm = memoFrontmatter(Array.isArray(r.scopes) ? r.scopes : []);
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

    /** "notes/Zikr.md#Before Relax" opens the note scrolled to that heading (a habit's [[Zikr#Before Relax]] link). */
    async openNote(path: unknown): Promise<void> {
        const [file, heading] = typeof path === 'string' ? path.split(/(?<=\.md)#/) : [path];
        await this.app.workspace.getLeaf('tab').openFile(this.noteFile(file), heading ? { eState: { subpath: `#${heading}` } } : undefined);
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
            memoFolder: this.folder('memo'),
            aiFolder: this.folder('ai'),
            journalFolder: this.folder('journal'),
            journalFolders: this.journalFolders(),
            insightsTarget: this.settings.insightsTarget.trim(),
            editMemosIn: this.settings.editMemosIn,
        };
    }

    /** A whatchadoin folder as it applies (cleaned; an unsafe value gives its default). */
    folder(kind: VaultFolderKind): string {
        const key = FOLDER_SETTING[kind];
        return cleanFolder(this.settings[key], DEFAULT_SETTINGS[key]);
    }

    /**
     * Sets one whatchadoin folder (D146): a vault-relative folder that stays inside the vault. Returns the folder as
     * saved, or throws a plain reason. Nothing moves: notes already in the old folder stay (moveFolder does that).
     */
    async setFolder(kind: VaultFolderKind, input: unknown): Promise<string> {
        const raw = typeof input === 'string' ? normalizePath(input.trim()) : '';
        const clean = cleanVaultFolder(raw, '');
        if (!clean) throw new Error('Type a folder inside the vault, e.g. ' + VAULT_FOLDERS[kind] + ' (no "..", not the vault root).');
        if (this.app.vault.getAbstractFileByPath(clean) instanceof TFile) throw new Error(`"${clean}" is a note, not a folder.`);
        const before = this.folder(kind);
        // the journal remembers where it was, so entries there are still read and kept private (D148)
        // never one that is or holds the AI or memo folder: it would make their notes private for good
        if (kind === 'journal' && before !== clean) {
            const keep = safePastFolders([before], [this.folder('ai'), this.folder('memo')]).length ? before : '';
            this.settings.journalPastFolders = withPastFormat(this.settings.journalPastFolders ?? [], keep, clean);
        }
        this.settings[FOLDER_SETTING[kind]] = clean;
        await this.saveSettings();
        this.agentListeners.forEach((cb) => cb());
        return clean;
    }

    /**
     * The settings tab's one-time offer (D146): an install still on a pre-D146 folder may move it to the whatchadoin/…
     * default. Moves the folder with Obsidian's file manager (links to its notes are updated as the user's "update
     * links" setting says), refuses when the target already exists, then points the setting at it.
     */
    async moveFolder(kind: VaultFolderKind): Promise<string> {
        const from = this.folder(kind), to = VAULT_FOLDERS[kind];
        if (from !== LEGACY_VAULT_FOLDERS[kind]) throw new Error(`Only the old default folder ${LEGACY_VAULT_FOLDERS[kind]} is moved this way.`);
        const node = this.app.vault.getAbstractFileByPath(from);
        if (!(node instanceof TFolder)) throw new Error(`There is no folder ${from} to move.`);
        if (this.app.vault.getAbstractFileByPath(to) || await this.app.vault.adapter.exists(to)) throw new Error(`${to} already exists, so nothing was moved. Move or merge it by hand, then set the folder here.`);
        await this.ensureFolders(to); // its parent (whatchadoin/) only: the move makes the folder itself
        const there = async (p: string) => this.app.vault.getAbstractFileByPath(p) instanceof TFolder || await this.app.vault.adapter.exists(p).catch(() => false);
        try {
            await this.app.fileManager.renameFile(node, to);
        } catch (err) {
            // a move that failed half way: point the setting where the notes are now, and say what is left where
            if (!(await there(to))) throw err;
            const left = await there(from);
            await this.setFolder(kind, to).catch(() => undefined);
            throw new Error(left
                ? `Only part of ${from} moved to ${to} (${(err as Error).message}). The setting now points at ${to}; move what is left in ${from} by hand.${kind === 'journal' ? ' Both folders are read meanwhile.' : ''}`
                : `${from} moved to ${to}, but Obsidian reported: ${(err as Error).message}. The setting now points at ${to}.`);
        }
        try {
            return await this.setFolder(kind, to);
        } catch (err) {
            throw new Error(`${from} moved to ${to}, but saving the setting failed (${(err as Error).message}). It points at ${to} until Obsidian restarts; set it again here.`);
        }
    }

    // ---- the journal: month notes (D62b) or the user's daily notes (D135) ------------------------------------------

    /** A file in Obsidian's config folder (`.obsidian/…`), or null. The vault index never lists these, so the adapter reads them. */
    private async configText(rel: string): Promise<string | null> {
        const p = normalizePath(`${this.app.vault.configDir}/${rel}`);
        try { return (await this.app.vault.adapter.exists(p)) ? await this.app.vault.adapter.read(p) : null; } catch { return null; }
    }

    /** The user's daily notes as Obsidian is set up (core Daily Notes, or Periodic Notes when it is on). */
    async dailyNotes(): Promise<{ enabled: boolean; settings: DailyNotesSettings }> {
        const files: ObsidianConfigFiles = {};
        for (const [k, rel] of Object.entries(CONFIG_FILES) as Array<[keyof ObsidianConfigFiles, string]>) files[k] = await this.configText(rel);
        return readDailyNotes(files);
    }

    /** Stops reading (and hiding) a journal folder used before; its notes stay where they are (D148). */
    async forgetPastJournalFolder(folder: string): Promise<string[]> {
        const fold = (p: string) => p.trim().toLowerCase();
        this.settings.journalPastFolders = (this.settings.journalPastFolders ?? []).filter((f) => fold(f) !== fold(folder));
        await this.saveSettings();
        this.agentListeners.forEach((cb) => cb());
        return this.settings.journalPastFolders;
    }

    /** The current journal folder, then every past one (D148). */
    journalFolders(): string[] {
        return journalFolders(this.journalConfig());
    }

    /** The journal settings as they apply: "Journal goes to", the folder, the name formats (D145). */
    journalConfig(): JournalNotesConfig {
        const cfg = journalNotesConfig(this.settings as unknown as Record<string, unknown>, () => false);
        return { ...cfg, folder: this.folder('journal'), pastFolders: safePastFolders(cfg.pastFolders, [this.folder('ai'), this.folder('memo')]) };
    }

    /** "Journal goes to" as it applies now, and what it uses (the app's Settings and this tab show it). */
    async journalSetup() {
        const dn = await this.dailyNotes();
        const cfg = this.journalConfig();
        return {
            goesTo: cfg.goesTo, folder: cfg.folder, monthFormat: cfg.monthFormat, dayFormat: cfg.dayFormat,
            target: this.destination(todayYmd(), cfg, dn.settings).path, dailyNotesOn: dn.enabled, dailyNotes: dn.settings,
        };
    }

    async setJournalMode(mode: unknown) {
        this.settings.journalGoesTo = journalGoesToOf(mode);
        await this.saveSettings();
        if (this.settingTab?.containerEl.isConnected) this.settingTab.display();
        return this.journalSetup();
    }

    /** The name format's check and an example note path for this tab's live preview. */
    previewJournalFormat(kind: NoteKind, format: string): { ok: true; path: string } | { ok: false; why: string } {
        const c = checkNameFormat(kind, format, journalFormatter);
        if (!c.ok) return c;
        const date = todayYmd();
        const cfg = { ...this.journalConfig(), [kind === 'month' ? 'monthFormat' : 'dayFormat']: format.trim() };
        return { ok: true, path: journalWritePath(kind, date, cfg, journalFormatter).path };
    }

    /**
     * Sets the month or day notes' name format (D145) after checking it names every period apart; the format it
     * replaces is kept as a past format, so notes already named with it are still read. Throws a plain reason.
     */
    async setJournalFormat(kind: NoteKind, format: unknown): Promise<string> {
        const f = typeof format === 'string' ? format.trim() : '';
        const c = checkNameFormat(kind, f, journalFormatter);
        if (!c.ok) throw new Error(c.why);
        const key = kind === 'month' ? 'journalMonthFormat' : 'journalDayFormat';
        const before = this.settings[key] || (kind === 'month' ? DEFAULT_MONTH_FORMAT : DEFAULT_DAY_FORMAT);
        if (before === f) return f;
        const past = this.settings.journalPastFormats ?? {};
        this.settings.journalPastFormats = { ...past, [kind]: withPastFormat(past[kind] ?? [], before, f) };
        this.settings[key] = f;
        await this.saveSettings();
        return f;
    }

    /**
     * Where an entry for `date` goes (D145): the month or day note in the journal folder, or Obsidian's daily note
     * (D135). `why`: the setting could not be followed (e.g. the daily note would leave the vault), said to the user.
     */
    private destination(date: string, cfg: JournalNotesConfig, dn: DailyNotesSettings): { mode: JournalGoesTo; path: string; why?: string } {
        if (cfg.goesTo === 'daily-notes') {
            const p = this.dailyPath(date, dn);
            if (p) return { mode: 'daily-notes', path: p };
            const m = journalWritePath('month', date, cfg, journalFormatter);
            return { mode: 'month', path: normalizePath(m.path), why: `Today's daily note would sit outside the vault (folder "${dn.folder}", format "${dn.format}"), so this entry went to the month note. Check Daily Notes' settings.` };
        }
        const w = journalWritePath(cfg.goesTo, date, cfg, journalFormatter);
        return { mode: cfg.goesTo, path: normalizePath(w.path), ...(w.why ? { why: `This entry went to ${w.path} because ${w.why}.` } : {}) };
    }

    /** A date's daily note path, named with Obsidian's own moment and the user's format (null when it would leave the vault). */
    private dailyPath(date: string, s: DailyNotesSettings): string | null {
        const p = dailyNotePath(s.folder, moment(localDate(date)).format(s.format));
        return p ? normalizePath(p) : null;
    }

    /** Creates every missing folder on the way to the file `path` (nested defaults like whatchadoin/memo; a date format may hold folders: YYYY/MM/…). */
    private async ensureFolders(path: string) {
        const parts = parentDir(path).split('/').filter(Boolean);
        for (let i = 1; i <= parts.length; i++) {
            const dir = parts.slice(0, i).join('/');
            const node = this.app.vault.getAbstractFileByPath(dir);
            if (node instanceof TFile) throw new Error(`"${dir}" is a note, not a folder.`);
            // on disk but not indexed yet (fresh iCloud delivery): it exists, creating it would throw
            if (!node && !(await this.app.vault.adapter.exists(dir).catch(() => false))) await this.app.vault.createFolder(dir);
        }
    }

    /** The user's daily template, found like Obsidian finds it (a link path); '' when none or unreadable. */
    private async dailyTemplate(template: string): Promise<string> {
        if (!template) return '';
        const f = this.app.metadataCache.getFirstLinkpathDest(normalizePath(template), '');
        return f instanceof TFile ? this.app.vault.read(f) : '';
    }

    /** Where today's entry goes (`date` = YYYY-MM-DD): the mode, the note's path, and whether it exists yet. */
    async journalTarget(date: unknown): Promise<{ mode: JournalGoesTo; path: string; exists: boolean }> {
        if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Journal date missing.');
        const dest = this.destination(date, this.journalConfig(), (await this.dailyNotes()).settings);
        const f = this.noteAt(dest.path);
        return { mode: dest.mode, path: f?.path ?? dest.path, exists: !!f };
    }

    /**
     * Appends one entry for `date` where "Journal goes to" says (D145): the month note (`entry`, dated heading) or the
     * day note (`dayEntry`, time heading) in the journal folder, or under `## whatchadoin` in Obsidian's daily note
     * (D135), made from the user's folder, format and template when missing. A new month or day note starts with its
     * first entry, nothing else (no template). Returns the path, and `notice` when the entry went somewhere new (the
     * destination changed since the last entry, D141) or the setting could not be followed.
     */
    async appendJournal(req: unknown): Promise<{ path: string; notice?: string }> {
        const r = (req ?? {}) as { title?: unknown; entry?: unknown; date?: unknown; dayEntry?: unknown };
        if (typeof r.entry !== 'string' || !r.entry.trim()) throw new Error('Journal entry is empty.');
        const entry = r.entry;
        const date = typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : todayYmd();
        const dayEntry = typeof r.dayEntry === 'string' && r.dayEntry.trim() ? r.dayEntry : null;
        const dn = await this.dailyNotes();
        const cfg = this.journalConfig();
        // without the time-heading form (a request from an older build) the entry can only go to a month note
        const dest = this.destination(date, dayEntry ? cfg : { ...cfg, goesTo: 'month' }, dn.settings);
        let written: string;
        if (dest.mode === 'daily-notes') {
            const s = dn.settings;
            written = await this.writeNote(dest.path, (data) => appendToJournalSection(data, dayEntry!),
                async () => appendToJournalSection(fillDailyTemplate(await this.dailyTemplate(s.template), date, new Date(), s.format, (d, fmt) => moment(d).format(fmt)), dayEntry!));
        } else {
            const text = dest.mode === 'day' ? dayEntry! : entry;
            written = await this.writeNote(dest.path, (data) => appendEntry(data, text), () => `${text}\n`);
        }
        const notices = dest.why ? [dest.why] : [];
        const key = journalDestinationKey(dest.mode, cfg, dn.settings);
        const before = this.settings.lastJournalTarget ?? legacyDestinationKey(this.settings.lastJournalMode, cfg, dn.settings);
        if (before !== key) {
            notices.push(destinationNotice(dest.mode, cfg, dn.settings, baseName(written).replace(/\.md$/, ''), before === null));
            this.settings.lastJournalTarget = key;
            delete this.settings.lastJournalMode;
            await this.saveSettings();
        }
        return { path: written, ...(notices.length ? { notice: notices.join(' ') } : {}) };
    }

    /** The note at `path` as Obsidian indexes it, or one whose path differs only in case (Mac and iPhone file systems ignore case). */
    private noteAt(path: string): TFile | null {
        const f = this.app.vault.getAbstractFileByPath(path);
        if (f instanceof TFile) return f;
        const low = path.toLowerCase();
        return this.app.vault.getMarkdownFiles().find((x) => x.path.toLowerCase() === low) ?? null;
    }

    /**
     * Changes the note at `path` with `edit`, never creating over a file: an indexed note goes through vault.process; a
     * file on disk Obsidian has not indexed yet (the MCP or iCloud just wrote it) through the adapter; only a path with
     * nothing there is created, with `fresh()`. Returns the path written.
     */
    private async writeNote(path: string, edit: (text: string) => string, fresh: () => string | Promise<string>): Promise<string> {
        const viaAdapter = async () => { const a = this.app.vault.adapter; await a.write(path, edit(await a.read(path))); return path; };
        const f = this.noteAt(path);
        if (f) { await this.app.vault.process(f, edit); return f.path; }
        if (this.app.vault.getAbstractFileByPath(path)) throw new Error(`"${path}" is a folder, not a note.`);
        if (await this.app.vault.adapter.exists(path)) return viaAdapter();
        await this.ensureFolders(path);
        const text = await fresh();
        try {
            await this.app.vault.create(path, text);
        } catch (err) {
            if (await this.app.vault.adapter.exists(path)) return viaAdapter(); // it appeared meanwhile
            throw err;
        }
        return path;
    }

    /**
     * Every journal note from `from` to `to` (YYYY-MM-DD, at most 800 days) wherever entries were written (D145): month
     * notes under every name they had, day notes, and Obsidian's daily notes' `## whatchadoin` sections (that section
     * only). Notes are found in Obsidian's index (any case) or on disk only (iCloud or the MCP just wrote them).
     */
    async journalRead(req: unknown): Promise<JournalRead> {
        const r = (req ?? {}) as { from?: unknown; to?: unknown };
        const ymd = /^\d{4}-\d{2}-\d{2}$/;
        if (typeof r.from !== 'string' || typeof r.to !== 'string' || !ymd.test(r.from) || !ymd.test(r.to)) throw new Error('from and to must be YYYY-MM-DD.');
        const { settings } = await this.dailyNotes();
        const index = new Map(this.app.vault.getMarkdownFiles().map((f) => [f.path.toLowerCase(), f] as const));
        const onDisk = new Map<string, Promise<Set<string>>>();
        const diskFiles = (dir: string) => {
            if (!onDisk.has(dir)) onDisk.set(dir, this.app.vault.adapter.list(dir || '/').then((l) => new Set(l.files.map((x) => normalizePath(x).toLowerCase())), () => new Set<string>()));
            return onDisk.get(dir)!;
        };
        const read = async (path: string) => {
            const p = normalizePath(path);
            const f = this.app.vault.getAbstractFileByPath(p) ?? index.get(p.toLowerCase()) ?? null;
            if (f instanceof TFile) return { path: f.path, text: await this.app.vault.read(f) };
            if (f || !(await diskFiles(parentDir(p))).has(p.toLowerCase())) return null;
            return { path: p, text: await this.app.vault.adapter.read(p) };
        };
        return readJournalNotes(r.from, r.to, this.journalConfig(), journalFormatter, read, (date) => {
            const p = this.dailyPath(date, settings);
            return p ? { path: p } : null;
        });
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
        const dir = normalizePath(`${parentDir(base)}/backups`);
        if (!(await this.app.vault.adapter.exists(dir))) await this.app.vault.createFolder(dir);
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const path = normalizePath(`${dir}/routine-${stamp}.json`);
        await this.app.vault.create(path, raw);
        if ((await this.app.vault.adapter.read(path)) !== raw) throw new Error('Backup check failed: the copy differs.');
        return path;
    }

    // ---- whatchadoin_ai: settings and vault tools ------------------------------------------------------------------

    get aiFolder(): string { return this.folder('ai'); }

    agentSettings() {
        return {
            name: this.settings.aiName || DEFAULT_SETTINGS.aiName,
            mode: this.settings.aiMode,
            agentsReadPrivateMemos: this.settings.agentsReadPrivateMemos,
            customInstructions: this.settings.aiCustomInstructions,
            instructionFiles: this.settings.instructionFiles,
            readOnlyFolders: this.settings.readOnlyFolders,
            aiFolder: this.aiFolder,
        };
    }

    /** One stored value per setting; the app's header, this settings tab and the command palette all land here. */
    async setAgent(patch: unknown, fromTab = false) {
        const p = (patch ?? {}) as Record<string, unknown>;
        const st = this.settings;
        if (typeof p.name === 'string') st.aiName = p.name.trim().slice(0, 60) || DEFAULT_SETTINGS.aiName;
        if (p.mode === 'safe' || p.mode === 'direct') st.aiMode = p.mode;
        if (typeof p.agentsReadPrivateMemos === 'boolean') st.agentsReadPrivateMemos = p.agentsReadPrivateMemos;
        if (typeof p.customInstructions === 'string') st.aiCustomInstructions = p.customInstructions.slice(0, 20_000);
        const paths = (v: unknown, md: boolean) => (Array.isArray(v) ? v.map((x) => cleanVaultPath(x, md)).filter((x): x is string => !!x) : null);
        if (p.instructionFiles === null) st.instructionFiles = null;
        else if (Array.isArray(p.instructionFiles)) st.instructionFiles = paths(p.instructionFiles, true)!.slice(0, MAX_INSTRUCTION_FILES);
        if (Array.isArray(p.readOnlyFolders)) st.readOnlyFolders = paths(p.readOnlyFolders, false)!;
        await this.saveSettings();
        this.agentListeners.forEach((cb) => cb());
        if (!fromTab && this.settingTab?.containerEl.isConnected) this.settingTab.display();
        return this.agentSettings();
    }

    onAgentChanged(cb: () => void) {
        this.agentListeners.add(cb);
        return () => this.agentListeners.delete(cb);
    }

    /**
     * Closed by the private-memo switch: a memo without `public`, and every note in a journal folder (current or past),
     * which holds no memo frontmatter since D145 but is private all the same (D148).
     */
    private isPrivateMemo(f: TFile): boolean {
        if (this.journalFolders().some((folder) => inJournal(f.path, folder))) return true;
        const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
        return !!fm && Object.prototype.hasOwnProperty.call(fm, MEMO_KEY) && !parseScopes(fm[MEMO_KEY]).includes('public');
    }

    /** Private memos are closed when the switch is off, or when the app asks (Public Mode). The app can only add hiding. */
    private hides(req: unknown): boolean {
        return !this.settings.agentsReadPrivateMemos || (req as { hidePrivate?: unknown } | null)?.hidePrivate === true;
    }

    /**
     * Public Mode (the app sets `hideJournal`): the journal is private (D108, D131), so its notes are neither read nor
     * listed: the month notes' folder, and every note holding a `## whatchadoin` section (daily notes, D136: the whole
     * note is hidden, not only the section). Returns the check, or null outside Public Mode. Folder paths are compared
     * cleaned and folded (any case, "/", "\\").
     */
    private hiddenJournal(req: unknown): ((path: unknown, text?: string) => boolean) | null {
        if ((req as { hideJournal?: unknown } | null)?.hideJournal !== true) return null;
        const folders = this.journalFolders();
        return (path, text) => {
            if (folders.some((folder) => inJournal(path, folder))) return true;
            if (text !== undefined && holdsJournal(text)) return true;
            const clean = typeof path === 'string' ? cleanVaultPath(path) : null;
            const f = clean ? this.app.vault.getAbstractFileByPath(clean) : null;
            return f instanceof TFile && this.cachedJournal(f);
        };
    }

    /** Obsidian's index says the note has a `## whatchadoin` heading. */
    private cachedJournal(f: TFile): boolean {
        return !!this.app.metadataCache.getFileCache(f)?.headings?.some((h) => h.level === 2 && h.heading.trim().toLowerCase() === JOURNAL_HEADING);
    }

    private refuseJournal(path: unknown, req: unknown, text?: string) {
        if (this.hiddenJournal(req)?.(path, text)) throw new Error('The journal is private while Public Mode is on.');
    }

    private agentNote(path: unknown, hide: boolean): TFile {
        const clean = cleanVaultPath(path);
        const f = clean ? this.app.vault.getAbstractFileByPath(clean) : null;
        if (!(f instanceof TFile)) throw new Error(`No note at "${String(path)}".`);
        if (hide && this.isPrivateMemo(f)) throw new Error('This is a private memo; access is off.');
        return f;
    }

    /** An embed of a private memo shows as "[private memo]" while access is off. */
    private stripPrivateEmbeds(text: string, from: string, hide: boolean): string {
        if (!hide) return text;
        return text.replace(/!\[\[([^\]|#]+)[^\]]*\]\]/g, (m, link: string) => {
            const f = this.app.metadataCache.getFirstLinkpathDest(link.trim(), from);
            return f && this.isPrivateMemo(f) ? '[private memo]' : m;
        });
    }

    async vaultInstructions(): Promise<Array<{ path: string; text: string; truncated: boolean }>> {
        const wanted = this.settings.instructionFiles ?? AUTO_INSTRUCTIONS.filter((p) => this.app.vault.getAbstractFileByPath(p) instanceof TFile).slice(0, 1);
        const out: Array<{ path: string; text: string; truncated: boolean }> = [];
        for (const p of wanted.slice(0, MAX_INSTRUCTION_FILES)) {
            const f = this.app.vault.getAbstractFileByPath(p);
            if (!(f instanceof TFile) || (this.hides(null) && this.isPrivateMemo(f))) continue;
            const text = await this.app.vault.cachedRead(f);
            out.push({ path: f.path, text: text.slice(0, MAX_INSTRUCTION_CHARS), truncated: text.length > MAX_INSTRUCTION_CHARS });
        }
        return out;
    }

    async vaultSearch(req: unknown) {
        const r = (req ?? {}) as { query?: unknown; limit?: unknown };
        const q = typeof r.query === 'string' ? r.query.trim().toLowerCase() : '';
        if (!q) throw new Error('Search words are missing.');
        const limit = Math.min(Math.max(Number(r.limit) || 20, 1), 50);
        const hide = this.hides(req);
        const journal = this.hiddenJournal(req);
        const hits: Array<{ path: string; name: string; snippet?: string }> = [];
        for (const f of this.app.vault.getMarkdownFiles()) {
            if (hits.length >= limit) break;
            if ((hide && this.isPrivateMemo(f)) || journal?.(f.path)) continue;
            // Public Mode: a note whose index is stale may still hold a journal section, so its text is checked too
            let text = journal ? await this.app.vault.cachedRead(f) : undefined;
            if (text !== undefined && journal?.(f.path, text)) continue;
            if (f.basename.toLowerCase().includes(q)) { hits.push({ path: f.path, name: f.basename }); continue; }
            text ??= await this.app.vault.cachedRead(f);
            const i = text.toLowerCase().indexOf(q);
            if (i >= 0) hits.push({ path: f.path, name: f.basename, snippet: this.stripPrivateEmbeds(text.slice(Math.max(0, i - 80), i + q.length + 80), f.path, hide).replace(/\s+/g, ' ') });
        }
        return hits;
    }

    async vaultRead(req: unknown) {
        this.refuseJournal((req as { path?: unknown } | null)?.path, req);
        const hide = this.hides(req);
        const f = this.agentNote((req as { path?: unknown } | null)?.path, hide);
        const text = await this.app.vault.read(f);
        this.refuseJournal(f.path, req, text);
        return { path: f.path, text: this.stripPrivateEmbeds(text, f.path, hide) };
    }

    vaultList(req: unknown) {
        const raw = (req as { folder?: unknown } | null)?.folder;
        this.refuseJournal(raw, req);
        const journal = this.hiddenJournal(req);
        const folder = typeof raw === 'string' && raw.trim() ? cleanVaultPath(raw, false) : '';
        const node = folder ? this.app.vault.getAbstractFileByPath(folder) : this.app.vault.getRoot();
        if (!(node instanceof TFolder)) throw new Error(`No folder at "${String(raw)}".`);
        const hide = this.hides(req);
        return {
            folders: node.children.filter((c): c is TFolder => c instanceof TFolder && !journal?.(c.path)).map((c) => c.path),
            notes: node.children.filter((c): c is TFile => c instanceof TFile && c.extension === 'md' && !journal?.(c.path))
                .map((f) => ({ path: f.path, name: f.basename, ...(hide && this.isPrivateMemo(f) ? { private: true } : {}) })),
        };
    }

    vaultBacklinks(req: unknown) {
        this.refuseJournal((req as { path?: unknown } | null)?.path, req);
        const journal = this.hiddenJournal(req);
        const hide = this.hides(req);
        const f = this.agentNote((req as { path?: unknown } | null)?.path, false);
        return Object.entries(this.app.metadataCache.resolvedLinks)
            .filter(([src, links]) => links[f.path] && src !== f.path)
            .map(([src]) => src)
            .filter((src) => { const s = this.app.vault.getAbstractFileByPath(src); return !journal?.(src) && !(hide && s instanceof TFile && this.isPrivateMemo(s)); });
    }

    /**
     * Goal rescan (D24): one page of the notes changed at or after `since`, OLDEST first, outside the AI folder; text cut
     * for tokens. `after` is the last note of the previous page ({mtime, path}), so the app pages through every change.
     */
    private changedFiles(req: unknown) {
        const r = (req ?? {}) as { since?: unknown; after?: { mtime?: unknown; path?: unknown } };
        const since = Number(r.since) || 0;
        const afterM = Number(r.after?.mtime), afterP = typeof r.after?.path === 'string' ? r.after.path : null;
        const hide = this.hides(req);
        const journal = this.hiddenJournal(req);
        return this.app.vault.getMarkdownFiles()
            .filter((f) => f.stat.mtime >= since && !isInside(f.path, this.aiFolder) && !(hide && this.isPrivateMemo(f)) && !journal?.(f.path))
            .sort((a, b) => a.stat.mtime - b.stat.mtime || a.path.localeCompare(b.path))
            .filter((f) => afterP === null || f.stat.mtime > afterM || (f.stat.mtime === afterM && f.path.localeCompare(afterP) > 0));
    }

    async vaultChanged(req: unknown) {
        const limit = Math.min(Math.max(Number((req as { limit?: unknown } | null)?.limit) || 40, 1), 100);
        const hide = this.hides(req);
        const journal = this.hiddenJournal(req);
        const page = await Promise.all(this.changedFiles(req).slice(0, limit).map(async (f) => ({ f, text: await this.app.vault.cachedRead(f) })));
        return page.filter(({ f, text }) => !journal?.(f.path, text)).map(({ f, text }) => ({ path: f.path, mtime: f.stat.mtime, text: this.stripPrivateEmbeds(text.slice(0, 6000), f.path, hide) }));
    }

    /** How many notes vaultChanged would page through (the app asks the user before a long, costly rescan). */
    vaultChangedCount(req: unknown): number {
        return this.changedFiles(req).length;
    }

    async vaultCapture(req: unknown) {
        const r = (req ?? {}) as { title?: unknown; text?: unknown; scopes?: unknown };
        const fm = Array.isArray(r.scopes) ? memoFrontmatter(r.scopes) : '';
        return { path: await this.notes.capture(typeof r.title === 'string' ? r.title : 'Capture', typeof r.text === 'string' ? r.text : '', fm) };
    }

    /** The plugin side of NoteWriteEngine: Vault API, so Obsidian sees every change. */
    private vaultIO(): VaultIO {
        const file = (p: string) => { const f = this.app.vault.getAbstractFileByPath(p); if (!(f instanceof TFile)) throw new Error(`No file at "${p}".`); return f; };
        // every missing folder on the way (the default AI folder is nested: whatchadoin/ai, D146)
        const ensureDir = (p: string) => this.ensureFolders(p).catch(() => undefined);
        return {
            exists: (p) => !!this.app.vault.getAbstractFileByPath(p),
            read: (p) => this.app.vault.read(file(p)),
            write: async (p, text) => {
                const f = this.app.vault.getAbstractFileByPath(p);
                if (f instanceof TFile) await this.app.vault.modify(f, text);
                else { await ensureDir(p); await this.app.vault.create(p, text); }
            },
            trash: (p) => this.app.fileManager.trashFile(file(p)),
            rename: async (from, to) => { await ensureDir(to); await this.app.fileManager.renameFile(file(from), to); },
            unlinkMemo: (p) => this.app.fileManager.processFrontMatter(file(p), (fm) => { delete fm[MEMO_KEY]; }),
            now: () => new Date(),
            newId: () => crypto.randomUUID(),
        };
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
                    const dir = parentDir(to);
                    if (dir && !(await a.exists(dir))) await a.mkdir(dir);
                    await a.write(to, raw);
                    if ((await a.read(to)) !== raw) throw new Error('the copy differs from the original; nothing was removed');
                    await a.remove(from);
                    const oldDir = parentDir(from);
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
        // A write must be a whole planner state; anything else (empty, truncated, other JSON) is refused so the file is never blanked.
        const problem = stateJsonProblem(json);
        if (problem) throw new Error(`Refusing to write: payload is not a whatchadoin state (${problem}).`);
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
        const dir = parentDir(path);
        if (dir) await this.ensureFolders(path); // nested default (whatchadoin/data); safe when the folder is on disk but not indexed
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
        const dir = parentDir(base);
        if (dir && !(await a.exists(dir))) return [];
        const { files } = await a.list(dir || '/');
        return files
            .map((f) => normalizePath(f))
            .filter((f) => f !== base && !f.endsWith('.tmp') && CONFLICT_RE.test(baseName(f)))
            .map(baseName);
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
        // Talk mode (D123) needs the microphone inside the app's frame; set before the document loads.
        frame.setAttribute('allow', 'microphone; autoplay');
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
        this.cleanups.push(this.plugin.onAgentChanged(() => frame.contentWindow?.postMessage({ wcd: 1, op: 'agentChanged' }, frameOrigin())));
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
                case 'agentGet': result = this.plugin.agentSettings(); break;
                case 'agentSet': result = await this.plugin.setAgent(req.payload); break;
                case 'vaultInstructions': result = await this.plugin.vaultInstructions(); break;
                case 'vaultSearch': result = await this.plugin.vaultSearch(req.payload); break;
                case 'vaultRead': result = await this.plugin.vaultRead(req.payload); break;
                case 'vaultList': result = this.plugin.vaultList(req.payload); break;
                case 'vaultBacklinks': result = this.plugin.vaultBacklinks(req.payload); break;
                case 'vaultChanged': result = await this.plugin.vaultChanged(req.payload); break;
                case 'vaultChangedCount': result = this.plugin.vaultChangedCount(req.payload); break;
                case 'vaultWrite': result = await this.plugin.notes.write((req.payload ?? {}) as Parameters<NoteWriteEngine['write']>[0]); break;
                case 'vaultCapture': result = await this.plugin.vaultCapture(req.payload); break;
                case 'vaultUndo': result = await this.plugin.notes.undo(req.payload); break;
                case 'journalRead': result = await this.plugin.journalRead(req.payload); break;
                case 'journalTarget': result = await this.plugin.journalTarget(req.payload); break;
                case 'journalSetup': result = await this.plugin.journalSetup(); break;
                case 'journalSetMode': result = await this.plugin.setJournalMode(req.payload); break;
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

        // ---- Where whatchadoin keeps things (D146, D149): the data file and three folders, each a path inside the vault ----
        new Setting(containerEl).setName('Folders').setHeading();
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

        const folderSetting = (kind: VaultFolderKind, name: string, desc: string) => {
            const row = new Setting(containerEl).setName(name).setDesc(desc).addText((t) =>
                t.setPlaceholder(VAULT_FOLDERS[kind]).setValue(this.plugin.folder(kind)).then((t) => {
                    t.inputEl.addEventListener('change', async () => {
                        try {
                            await this.plugin.setFolder(kind, t.getValue());
                            this.display();
                        } catch (e) {
                            new Notice(`whatchadoin: ${(e as Error).message}`);
                            t.setValue(this.plugin.folder(kind));
                        }
                    });
                }));
            // one-time offer for an install still on a pre-D146 folder
            if (this.plugin.folder(kind) === LEGACY_VAULT_FOLDERS[kind] && this.app.vault.getAbstractFileByPath(LEGACY_VAULT_FOLDERS[kind]) instanceof TFolder
                && !this.app.vault.getAbstractFileByPath(VAULT_FOLDERS[kind])) {
                row.addButton((b) => b.setButtonText(`Move to ${VAULT_FOLDERS[kind]}`).setTooltip(`Moves ${LEGACY_VAULT_FOLDERS[kind]} into the whatchadoin folder; links to its notes are updated as your "Automatically update internal links" setting says.`)
                    .onClick(async () => {
                        try {
                            const to = await this.plugin.moveFolder(kind);
                            new Notice(`whatchadoin: moved to ${to}.`);
                        } catch (e) {
                            new Notice(`whatchadoin: ${(e as Error).message}`);
                        }
                        this.display();
                    }));
            }
        };
        folderSetting('ai', 'AI folder', 'whatchadoin_ai leaves captures, proposals and its change log here for you to review. In Safe mode it writes nowhere else.');
        folderSetting('memo', 'Memo folder', 'New memos ("+ Life memo", "+ Routine memo") are made here. Any note anywhere becomes a memo by adding whatchadoin-memo to its frontmatter.');
        const past = this.plugin.journalFolders().slice(1);
        folderSetting('journal', 'Journal folder', `The Daily Gist journal's month and day notes. Private: hidden from whatchadoin_ai in Public Mode and when it may not read private memos. Changing it moves nothing; folders used before stay read and private until you forget them below.`);
        for (const folder of past) {
            new Setting(containerEl).setName(`Earlier journal folder: ${folder}`)
                .setDesc('Still read, and private like the journal folder. Forget it once its notes are moved or no longer journal notes; nothing is deleted.')
                .addButton((b) => b.setButtonText('Forget').onClick(async () => {
                    await this.plugin.forgetPastJournalFolder(folder);
                    this.display();
                }));
        }

        // ---- Journal (D145) ----
        new Setting(containerEl).setName('Journal').setHeading();
        const goesTo = new Setting(containerEl).setName('Journal goes to').setDesc('Reading your Daily Notes settings…');
        void this.plugin.journalSetup().then((j) => {
            const dn = j.dailyNotes;
            const from = dn.source === 'periodic-notes' ? 'Periodic Notes' : 'Daily Notes';
            const now = `Today's entry goes to ${j.target}.`;
            goesTo.setDesc(j.goesTo === 'daily-notes'
                ? `Each entry goes under "## whatchadoin" in that day's daily note (${dn.folder || 'the vault root'}, named ${dn.format}, as set in ${from}); a missing day note is made from your template, nothing else in it changes. ${now}`
                : `Each entry is appended to one note per ${j.goesTo === 'month' ? 'month' : 'day'} in the journal folder, named with the format below. No template: just what you write, with its time. ${now} Reading covers every place, so switching loses nothing.`);
            goesTo.addDropdown((d) => d.addOption('month', JOURNAL_GOES_TO_LABEL.month).addOption('day', JOURNAL_GOES_TO_LABEL.day).addOption('daily-notes', JOURNAL_GOES_TO_LABEL['daily-notes'])
                .setValue(j.goesTo).onChange((v) => void this.plugin.setJournalMode(v)));
        });
        const formatSetting = (kind: NoteKind, name: string, used: string) => {
            const key = kind === 'month' ? 'journalMonthFormat' : 'journalDayFormat';
            const fallback = kind === 'month' ? DEFAULT_MONTH_FORMAT : DEFAULT_DAY_FORMAT;
            const row = new Setting(containerEl).setName(name);
            const preview = (format: string) => {
                const r = this.plugin.previewJournalFormat(kind, format);
                row.setDesc(`${used} Moment tokens, e.g. ${fallback}. ${r.ok ? `→ ${r.path}` : r.why}`);
                return r.ok;
            };
            preview(this.plugin.settings[key] || fallback);
            row.addText((t) => t.setPlaceholder(fallback).setValue(this.plugin.settings[key] || fallback).then((t) => {
                t.inputEl.addEventListener('input', () => preview(t.getValue()));
                t.inputEl.addEventListener('change', async () => {
                    try {
                        await this.plugin.setJournalFormat(kind, t.getValue());
                    } catch (e) {
                        new Notice(`whatchadoin: ${(e as Error).message}`);
                        t.setValue(this.plugin.settings[key] || fallback);
                    }
                    preview(t.getValue());
                });
            }));
        };
        formatSetting('month', 'Month note name', 'With "One note per month". Notes named with an earlier format (or "Journal — December 2026") are still read.');
        formatSetting('day', 'Day note name', 'With "One note per day". May hold folders, e.g. YYYY/MM/YYYY-MM-DD. Notes named with an earlier format are still read.');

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

        new Setting(containerEl).setName('whatchadoin_ai').setHeading();
        const agent = this.plugin.agentSettings();
        const save = (patch: Record<string, unknown>) => this.plugin.setAgent(patch, true);
        new Setting(containerEl)
            .setName('Name')
            .setDesc('What the in-app AI is called, in the app and in its instructions.')
            .addText((t) => t.setPlaceholder('whatchadoin_ai').setValue(agent.name).then((t) => {
                t.inputEl.addEventListener('change', () => void save({ name: t.getValue() }));
            }));
        new Setting(containerEl)
            .setName('Write mode')
            .setDesc(`Safe: it reads everything but writes only inside the AI folder (${this.plugin.aiFolder}); a change to any other note becomes a proposal file there. Direct: it may edit your notes and memos; every change is logged in the AI folder with an Undo.`)
            .addDropdown((d) => d.addOption('safe', 'Safe (recommended)').addOption('direct', 'Direct').setValue(agent.mode)
                .onChange((v) => void save({ mode: v === 'direct' ? 'direct' : 'safe' })));
        new Setting(containerEl)
            .setName('Agents can read private memos')
            .setDesc('Off: whatchadoin_ai (and agents that follow this setting) may see a private memo\'s name, never open, quote or summarise it. Also in the command palette and the lock in whatchadoin_ai\'s header.')
            .addToggle((t) => t.setValue(agent.agentsReadPrivateMemos).onChange((v) => void save({ agentsReadPrivateMemos: v })));
        new Setting(containerEl)
            .setName('Instruction files: auto-detect')
            .setDesc('On: whatchadoin_ai reads AGENTS.md at the vault root, or CLAUDE.md if there is no AGENTS.md. Off: it reads the files listed below (none if the list is empty).')
            .addToggle((t) => t.setValue(agent.instructionFiles === null).onChange(async (v) => {
                await save({ instructionFiles: v ? null : [] });
                this.display();
            }));
        if (agent.instructionFiles !== null) {
            new Setting(containerEl)
                .setName('Instruction files')
                .setDesc('One vault path per line, e.g. AGENTS.md or wiki/me.md. Each file is cut at 20,000 characters.')
                .addTextArea((t) => t.setPlaceholder('AGENTS.md').setValue(agent.instructionFiles!.join('\n')).then((t) => {
                    t.inputEl.rows = 3;
                    t.inputEl.addEventListener('change', () => void save({ instructionFiles: t.getValue().split('\n').map((x) => x.trim()).filter(Boolean) }));
                }));
        }
        // an entry that names no folder protects nothing: say so (compared folded, like the check itself)
        const folders = new Set(this.app.vault.getAllLoadedFiles().filter((f): f is TFolder => f instanceof TFolder).map((f) => foldPath(f.path)));
        const unknown = agent.readOnlyFolders.filter((f) => !folders.has(foldPath(f)));
        new Setting(containerEl)
            .setName('Read-only folders')
            .setDesc(`One folder per line. whatchadoin_ai may read notes here but never change them, in Safe or Direct mode (e.g. raw). Upper or lower case does not matter.${unknown.length ? ` No folder named: ${unknown.join(', ')}.` : ''}`)
            .addTextArea((t) => t.setPlaceholder('raw').setValue(agent.readOnlyFolders.join('\n')).then((t) => {
                t.inputEl.rows = 2;
                t.inputEl.addEventListener('change', () => void save({ readOnlyFolders: t.getValue().split('\n').map((x) => x.trim()).filter(Boolean) }).then(() => this.display()));
            }));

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

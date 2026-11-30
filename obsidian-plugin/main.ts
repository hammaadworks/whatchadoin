import { App, ItemView, Notice, Plugin, PluginSettingTab, Setting, TFile, WorkspaceLeaf, normalizePath, requestUrl } from 'obsidian';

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
}
const DEFAULT_SETTINGS: WcdSettings = { statePath: DEFAULT_STATE_PATH, aiConfig: null };

/** Runs inside the iframe: exposes the host the app expects and relays calls to the plugin via postMessage. */
const SHIM = `<script>(function(){var p=window.parent,n=0,pend={},cbs=[];
function call(op,payload){return new Promise(function(res,rej){var id=++n;pend[id]={res:res,rej:rej};p.postMessage({wcd:1,id:id,op:op,payload:payload},'*');});}
window.addEventListener('message',function(e){if(e.source!==p)return;var d=e.data;if(!d||d.wcd!==1)return;
if(d.op==='change'){cbs.slice().forEach(function(f){f();});return;}
var q=pend[d.id];if(!q)return;delete pend[d.id];if(d.ok)q.res(d.result);else q.rej(new Error(d.error));});
window.__WHATCHADOIN_HOST__={kind:'obsidian',
read:function(){return call('read');},write:function(j){return call('write',j);},
onChange:function(cb){cbs.push(cb);return function(){cbs=cbs.filter(function(f){return f!==cb;});};},
aiConfig:{get:function(){return call('aiGet');},set:function(j){return call('aiSet',j);}},
http:function(r){return call('http',r);}};})();</script>`;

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

type BridgeOp = 'read' | 'write' | 'aiGet' | 'aiSet' | 'http';
interface BridgeRequest { wcd: 1; id: number; op: BridgeOp; payload?: unknown }
const OPS = new Set<BridgeOp>(['read', 'write', 'aiGet', 'aiSet', 'http']);

export default class WhatchadoinPlugin extends Plugin {
    settings: WcdSettings = { ...DEFAULT_SETTINGS };
    /** Last file content we wrote or observed; a differing read is an external change, an equal one is our echo. */
    private lastSeen: string | null = null;
    private changeListeners = new Set<() => void>();
    private conflictListeners = new Set<(names: string[]) => void>();
    /** mtime:size of the state file at the last poll; the file is re-read only when it changes. */
    private lastStatKey: string | null = null;
    private checking = false;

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
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }

    /**
     * Called after the state path changes. Open views keep their data until reopened, so a half-typed
     * path never triggers a reload or a write into the wrong file.
     */
    async onStatePathChanged() {
        this.lastSeen = null;
        this.lastStatKey = null;
        new Notice('whatchadoin: data file changed. Close and reopen the whatchadoin tab to load it.');
    }

    async openView() {
        const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
        const leaf = existing ?? this.app.workspace.getLeaf('tab');
        if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: true });
        this.app.workspace.revealLeaf(leaf);
    }

    async readState(): Promise<string | null> {
        const a = this.app.vault.adapter;
        if (!(await a.exists(this.statePath))) return null;
        const raw = await a.read(this.statePath);
        this.lastSeen = raw;
        return raw;
    }

    async writeState(json: string): Promise<void> {
        if (!isStateJson(json)) throw new Error('Refusing to write: payload is not a whatchadoin state (needs revision and routines).');
        const a = this.app.vault.adapter;
        const path = this.statePath;
        if (path.includes('/')) await this.ensureDir(path.slice(0, path.lastIndexOf('/')));
        this.lastSeen = json;
        const tmp = `${path}.tmp`;
        await a.write(tmp, json);
        try {
            await a.rename(tmp, path);
        } catch {
            // Some adapters refuse to rename over an existing file: write directly and clean up.
            await a.write(path, json);
            if (await a.exists(tmp)) await a.remove(tmp);
        }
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
        if (!r || typeof r.url !== 'string' || !r.url.startsWith('https://')) throw new Error('Only https:// requests are allowed.');
        const res = await requestUrl({
            url: r.url,
            method: r.method || 'GET',
            headers: r.headers,
            body: r.body,
            throw: false,
        });
        return { status: res.status, headers: res.headers ?? {}, text: res.text };
    }

    private async ensureDir(dir: string) {
        const a = this.app.vault.adapter;
        let cur = '';
        for (const part of dir.split('/')) {
            cur = cur ? `${cur}/${part}` : part;
            if (!(await a.exists(cur))) await a.mkdir(cur);
        }
    }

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

        const onMessage = (e: MessageEvent) => {
            if (e.source !== frame.contentWindow) return;
            const d = e.data as BridgeRequest;
            if (!d || d.wcd !== 1 || !OPS.has(d.op)) return;
            void this.handle(d, setBanner);
        };
        window.addEventListener('message', onMessage);
        this.cleanups.push(() => window.removeEventListener('message', onMessage));
        this.cleanups.push(this.plugin.onChange(() => frame.contentWindow?.postMessage({ wcd: 1, op: 'change' }, '*')));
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
            this.frame?.contentWindow?.postMessage({ wcd: 1, id: req.id, ...m }, '*');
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
            .setDesc(`Vault-relative path to the JSON file that holds all your planner data. Default: ${DEFAULT_STATE_PATH}. AI agents (Claude Code, MCP) should point at the same file.`)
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
                            if (clean === this.plugin.settings.statePath) return;
                            this.plugin.settings.statePath = clean;
                            await this.plugin.saveSettings();
                            await this.plugin.onStatePathChanged();
                        });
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

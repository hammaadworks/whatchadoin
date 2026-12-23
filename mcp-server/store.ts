import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stateProblem } from '../src/utils/stateShape.ts';
import { createDefaultState, loadState } from '../src/utils/loadState.ts';
import { storedState } from '../src/utils/templateBlocks.ts';
import { resolveVaultFolder, type VaultFolderKind } from '../src/utils/vaultFolders.ts';
import type {
    WhatchadoinState,
    Routine,
    LifeGoal,
    MoneyGoal,
    QuickTask,
    CounterItem,
    CoinsEntry,
    NoteItem
} from '../src/types/schema.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Default anchors to <project_root>/data/routine.json
export const PROJECT_ROOT = path.resolve(__dirname, '..');
export const DEFAULT_STATE_PATH = path.resolve(PROJECT_ROOT, 'data/routine.json');
/** Where the planner lives inside an Obsidian vault (used by `--vault <vaultRoot>`). */
export const VAULT_STATE_RELATIVE = path.join('data', 'whatchadoin', 'routine.json');

function expandHome(p: string): string {
    if (p === '~') return process.env.HOME || p;
    if (p.startsWith('~/')) return path.join(process.env.HOME || '~', p.slice(2));
    return p;
}

/**
 * The whatchadoin plugin's data.json in a vault. Obsidian's config folder is `.obsidian` unless the vault renamed it
 * (then the plugin records the name as `configDir`, D140); a renamed one is found as the hidden folder holding the
 * plugin's data.
 */
export function pluginDataFile(vaultRoot: string): string {
    const rel = path.join('plugins', 'whatchadoin', 'data.json');
    const standard = path.join(vaultRoot, '.obsidian', rel);
    if (fs.existsSync(standard)) return standard;
    try {
        for (const e of fs.readdirSync(vaultRoot, { withFileTypes: true })) {
            if (e.isDirectory() && e.name.startsWith('.') && fs.existsSync(path.join(vaultRoot, e.name, rel))) return path.join(vaultRoot, e.name, rel);
        }
    } catch { /* unreadable vault root: the standard place */ }
    return standard;
}

/** The plugin's saved settings, or {}. */
export function pluginSettings(vaultRoot: string): Record<string, any> {
    try { return JSON.parse(fs.readFileSync(pluginDataFile(vaultRoot), 'utf8')) ?? {}; } catch { return {}; }
}

/** Obsidian's config folder (vault-relative): the one the plugin recorded, else the folder holding its data, else `.obsidian`. */
export function vaultConfigDir(vaultRoot: string): string {
    const recorded = pluginSettings(vaultRoot).configDir;
    if (typeof recorded === 'string' && /^[^/\\]+$/.test(recorded) && recorded !== '..' && recorded !== '.' && fs.existsSync(path.join(vaultRoot, recorded))) return recorded;
    return path.basename(path.dirname(path.dirname(path.dirname(pluginDataFile(vaultRoot)))));
}

/** The plugin's configured data path inside a vault, if it is a safe vault-relative .json path; else the default. */
export function vaultStateRelative(vaultRoot: string): string {
    const cfg = pluginSettings(vaultRoot);
    const p = typeof cfg?.statePath === 'string' ? cfg.statePath.trim().replace(/^\/+/, '') : '';
    if (p.endsWith('.json') && !p.split('/').some((seg: string) => seg === '..' || seg === '.')) return p;
    return VAULT_STATE_RELATIVE;
}

/** The vault root given with `--vault`, or null (design log section 38: the journal then lives in the vault). */
export function vaultRoot(argv: string[] = process.argv.slice(2)): string | null {
    const v = readArg(argv, '--vault');
    return v ? path.resolve(expandHome(v)) : null;
}

/**
 * One of whatchadoin's folders as the plugin resolves it (D146): its setting in data.json, else the pre-D146 folder
 * when it exists in the vault (the plugin pins it on its next load), else the whatchadoin/… default.
 */
export function vaultFolder(vaultRoot: string, kind: VaultFolderKind): string {
    return resolveVaultFolder(pluginSettings(vaultRoot), kind, (f) => {
        try { return fs.statSync(path.join(vaultRoot, f)).isDirectory(); } catch { return false; }
    });
}

function readArg(argv: string[], flag: string): string | undefined {
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i]!;
        if (a === flag) {
            const v = argv[i + 1];
            if (!v || v.startsWith('--')) throw new Error(`${flag} needs a path argument`);
            return v;
        }
        if (a.startsWith(flag + '=')) return a.slice(flag.length + 1);
    }
    return undefined;
}

/**
 * Resolves the state file. Precedence: `--state <file>` > `--vault <vaultRoot>` > WHATCHADOIN_STATE_PATH > default.
 * `--vault <root>` follows the Obsidian plugin's "Planner data file" setting (`<root>/.obsidian/plugins/whatchadoin/data.json`
 * → statePath), so the app and every agent always share one file; without that setting it is `<root>/data/whatchadoin/routine.json`.
 */
export function resolveStatePath(argv: string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): { path: string; source: 'arg:state' | 'arg:vault' | 'env' | 'default' } {
    const stateArg = readArg(argv, '--state');
    if (stateArg) return { path: path.resolve(expandHome(stateArg)), source: 'arg:state' };
    const vaultArg = readArg(argv, '--vault');
    if (vaultArg) { const root = path.resolve(expandHome(vaultArg)); return { path: path.resolve(root, vaultStateRelative(root)), source: 'arg:vault' }; }
    if (env.WHATCHADOIN_STATE_PATH) return { path: path.resolve(expandHome(env.WHATCHADOIN_STATE_PATH)), source: 'env' };
    return { path: DEFAULT_STATE_PATH, source: 'default' };
}

const RESOLVED = resolveStatePath();
export const STATE_FILE_PATH = RESOLVED.path;
export const STATE_PATH_SOURCE = RESOLVED.source;
export const SYNC_CONFIG_PATH = path.resolve(PROJECT_ROOT, '.sync_config.json');

/** Blanks any AI API key in the state (keys live in the Obsidian plugin's settings, never in routine.json). Mutates and returns the state. */
export function stripApiKeys<T extends { settings?: any }>(state: T): T {
    const ai = state?.settings?.aiConfig;
    if (ai && typeof ai === 'object') {
        if (typeof ai.apiKey === 'string' && ai.apiKey) ai.apiKey = '';
        if (Array.isArray(ai.profiles)) {
            for (const p of ai.profiles) {
                if (p && typeof p === 'object' && typeof p.apiKey === 'string' && p.apiKey) p.apiKey = '';
            }
        }
    }
    return state;
}

/** Throws unless `s` is a whole canonical state object; guards against ever writing a partial or foreign payload. */
export function assertStatePayload(s: unknown): asserts s is WhatchadoinState {
    const why = stateProblem(s);
    if (why) throw new Error(`Refusing to write a non-state payload (${why}).`);
}

/** Atomic write: temp file in the same folder, then rename. */
export function writeAtomic(filePath: string, data: string): void {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tempPath = `${filePath}.${process.pid}.tmp`;
    try {
        fs.writeFileSync(tempPath, data, 'utf-8');
        fs.renameSync(tempPath, filePath);
    } catch (e) {
        try { fs.unlinkSync(tempPath); } catch { /* already gone */ }
        throw e;
    }
}

export type { WhatchadoinState } from '../src/types/schema.ts';

/** The file (or a Gist payload) as a whole state: the shared loader, so the MCP keeps every field the app keeps. */
export const normalizeLoadedState = loadState;

const stampOf = (s: { revision?: number; updatedAt?: string } | null) => (s ? `${s.revision ?? ''}|${s.updatedAt ?? ''}` : null);

/** The file's revision|updatedAt, or null when it is missing or unreadable (those cases are guarded elsewhere). */
function readStamp(file: string): string | null {
    try { return stampOf(JSON.parse(fs.readFileSync(file, 'utf-8'))); } catch { return null; }
}

class Store {
    private state: WhatchadoinState | null = null;
    private lastMtime: number = 0;
    /** revision|updatedAt of the file as last read or written: save() refuses when the disk no longer matches (no stale overwrite). */
    private baseStamp: string | null = null;
    private saveListeners = new Set<() => void>();
    /** Set while the state file exists but cannot be parsed: never write over it. */
    private corruptReason: string | null = null;

    constructor() {
        this.load();
    }

    public onSave(listener: () => void): () => void {
        this.saveListeners.add(listener);
        return () => this.saveListeners.delete(listener);
    }

    public get filePath(): string {
        return STATE_FILE_PATH;
    }

    public getState(): WhatchadoinState {
        this.checkReload();
        if (!this.state) throw new Error(`Whatchadoin state file is unreadable (${this.corruptReason}); a copy was kept beside it. Fix or restore the file.`);
        return this.state;
    }

    public checkReload(): void {
        try {
            if (fs.existsSync(STATE_FILE_PATH)) {
                const stat = fs.statSync(STATE_FILE_PATH);
                if (stat.mtimeMs !== this.lastMtime) { // !== : a file swapped in with an older mtime (iCloud, restore) must reload too
                    this.load();
                }
            }
        } catch (e) {
            console.error('[Store] Error checking file reload:', e);
        }
    }

    public load(): WhatchadoinState {
        try {
            let targetPath = STATE_FILE_PATH;
            // Fallback (default path only): if data/routine.json does not exist yet, check legacy ./routine.json
            if (STATE_PATH_SOURCE === 'default' && !fs.existsSync(targetPath)) {
                const legacyPath = path.resolve(PROJECT_ROOT, 'routine.json');
                if (fs.existsSync(legacyPath)) {
                    targetPath = legacyPath;
                }
            }

            if (fs.existsSync(targetPath)) {
                const stat = fs.statSync(targetPath);
                let raw: string;
                try {
                    raw = fs.readFileSync(targetPath, 'utf-8');
                    const parsed = JSON.parse(raw);
                    this.baseStamp = stampOf(parsed); // from the raw file, before normalising fills any gaps
                    this.state = normalizeLoadedState(parsed);
                } catch (e) {
                    // File exists but is unreadable (conflict copy, half-synced): keep the last good state, never fall back to a default or overwrite it.
                    console.error('[Store] State file exists but cannot be parsed; refusing to replace it:', e);
                    this.corruptReason = (e as Error).message;
                    this.lastMtime = stat.mtimeMs; // retry only when the file changes; copy once per change
                    try { fs.copyFileSync(targetPath, `${targetPath}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`); } catch { /* best effort */ }
                    return this.state as WhatchadoinState;
                }
                this.corruptReason = null;
                this.lastMtime = stat.mtimeMs;
                return this.state;
            }
        } catch (e) {
            console.error('[Store] Failed to read state file:', e);
        }
        this.corruptReason = null;

        this.state = createDefaultState();
        return this.state;
    }

    public save(): void {
        if (!this.state) return;
        if (this.corruptReason) throw new Error(`Refusing to overwrite an unreadable state file (${this.corruptReason}). Fix or restore it first.`);
        assertStatePayload(this.state);
        // Never write over a file another writer changed since we read it: drop our stale copy and ask for a retry.
        const disk = readStamp(STATE_FILE_PATH);
        if (disk !== null && this.baseStamp !== null && disk !== this.baseStamp) {
            this.load();
            throw new Error('The data file was changed by another app or device after it was read. Nothing was saved; run the request again.');
        }
        try {
            this.state.updatedAt = new Date().toISOString();
            this.state.revision = (this.state.revision || 1) + 1;
            if (!this.state.lineage) this.state.lineage = randomUUID();
            stripApiKeys(this.state);

            // Write atomically to avoid partial file writes
            // slim at rest, full in memory (utils/templateBlocks): blocks show a renamed habit's new name at once
            const stored = storedState(this.state);
            writeAtomic(STATE_FILE_PATH, JSON.stringify(stored, null, 2));
            this.state = normalizeLoadedState(stored);
            const stat = fs.statSync(STATE_FILE_PATH);
            this.lastMtime = stat.mtimeMs;
            this.baseStamp = stampOf(this.state);

            // Notify save listeners (e.g. background Gist sync)
            this.saveListeners.forEach(fn => {
                try { fn(); } catch (err) { console.error('[Store] onSave error:', err); }
            });
        } catch (e) {
            console.error('[Store] Failed to save state file:', e);
            // the change was not saved: drop it from memory too, so later reads and saves never carry it
            try { this.load(); } catch (reloadErr) { console.error('[Store] Reload after a failed save:', reloadErr); }
            throw new Error(`Failed to persist whatchadoin state: ${(e as Error).message}`);
        }
    }

    /** Replaces the whole state with one pulled from a remote (Gist) copy, keeping its revision; atomic, keys stripped. */
    public replaceFromRemote(next: WhatchadoinState): void {
        if (this.corruptReason) throw new Error(`Refusing to overwrite an unreadable state file (${this.corruptReason}).`);
        stripApiKeys(next);
        assertStatePayload(next);
        // A remote copy may be older than it looks (merged elsewhere and re-stamped): keep a dated copy of the file it replaces.
        if (fs.existsSync(STATE_FILE_PATH)) {
            const dir = path.join(path.dirname(STATE_FILE_PATH), 'backups');
            fs.mkdirSync(dir, { recursive: true });
            fs.copyFileSync(STATE_FILE_PATH, path.join(dir, `routine_before-gist-pull_${new Date().toISOString().replace(/[:.]/g, '-')}.json`));
        }
        writeAtomic(STATE_FILE_PATH, JSON.stringify(storedState(next), null, 2));
        this.state = normalizeLoadedState(storedState(next));
        this.lastMtime = fs.statSync(STATE_FILE_PATH).mtimeMs;
        this.baseStamp = stampOf(next);
    }

    // Getters and Mutators

    /** Saves a whole next state built by a shared tool (src/tools/*): one write, same guards as every save. */
    public apply(next: WhatchadoinState): void {
        this.state = next;
        this.save();
    }

    public getRoutines(): Routine[] {
        return this.getState().routines;
    }

    public getActiveRoutine(): Routine | null {
        const state = this.getState();
        const active = state.routines.find(r => r.id === state.activeRoutineId);
        return active || state.routines[0] || null;
    }

    public updateActiveRoutine(updates: Partial<Routine>): Routine {
        const state = this.getState();
        const active = this.getActiveRoutine();
        if (!active) throw new Error("No active routine found");

        const updated = { ...active, ...updates };
        const idx = state.routines.findIndex(r => r.id === active.id);
        if (idx !== -1) {
            state.routines[idx] = updated;
        } else {
            state.routines.push(updated);
        }
        this.save();
        return updated;
    }

    public setRoutines(routines: Routine[]): void {
        this.getState().routines = routines;
        this.save();
    }

    public setActiveRoutineId(id: string): void {
        this.getState().activeRoutineId = id;
        this.save();
    }

    public getLifeGoals(): LifeGoal[] {
        return this.getState().goals.life;
    }

    public setLifeGoals(goals: LifeGoal[]): void {
        this.getState().goals.life = goals;
        this.save();
    }

    public getMoneyGoals(): MoneyGoal[] {
        return this.getState().goals.money;
    }

    public setMoneyGoals(goals: MoneyGoal[]): void {
        this.getState().goals.money = goals;
        this.save();
    }

    public getQuickTasks(): QuickTask[] {
        return this.getState().tasks.quick;
    }

    public setQuickTasks(tasks: QuickTask[]): void {
        this.getState().tasks.quick = tasks;
        this.save();
    }

    public getCounters(): CounterItem[] {
        return this.getState().counters;
    }

    public setCounters(counters: CounterItem[]): void {
        this.getState().counters = counters;
        this.save();
    }

    public getCoins(): { entries: CoinsEntry[]; targets: Record<string, number> } {
        const state = this.getState();
        return { entries: state.coins.entries, targets: state.coins.targets };
    }

    public setCoinsEntries(entries: CoinsEntry[]): void {
        this.getState().coins.entries = entries;
        this.save();
    }

    public setCoinsTargets(targets: Record<string, number>): void {
        this.getState().coins.targets = targets;
        this.save();
    }

    public getMilestones(): Record<string, string> {
        return this.getState().milestones;
    }

    public setMilestones(milestones: Record<string, string>): void {
        this.getState().milestones = milestones;
        this.save();
    }

    public getMemos(routineId?: string): NoteItem[] {
        const state = this.getState();
        const rId = routineId || state.activeRoutineId;
        return state.plans.byRoutine[rId] || [];
    }

    public setMemos(routineId: string, memos: NoteItem[]): void {
        const state = this.getState();
        if (!state.plans.byRoutine) state.plans.byRoutine = {};
        state.plans.byRoutine[routineId] = memos;
        this.save();
    }

    public getCurrency(): string {
        return this.getState().settings.currency;
    }

    public setCurrency(currency: string): void {
        this.getState().settings.currency = currency;
        this.save();
    }
}

export const store = new Store();

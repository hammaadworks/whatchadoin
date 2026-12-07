import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
    WhatchadoinState,
    Routine,
    LifeGoal,
    MoneyGoal,
    QuickTask,
    CounterItem,
    CoinsEntry,
    QuoteItem,
    NoteItem
} from './types.ts';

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

/** The plugin's configured data path inside a vault, if it is a safe vault-relative .json path; else the default. */
export function vaultStateRelative(vaultRoot: string): string {
    try {
        const cfg = JSON.parse(fs.readFileSync(path.join(vaultRoot, '.obsidian', 'plugins', 'whatchadoin', 'data.json'), 'utf8'));
        const p = typeof cfg?.statePath === 'string' ? cfg.statePath.trim().replace(/^\/+/, '') : '';
        if (p.endsWith('.json') && !p.split('/').some((seg: string) => seg === '..' || seg === '.')) return p;
    } catch { /* no plugin settings yet: use the default */ }
    return VAULT_STATE_RELATIVE;
}

/** The vault root given with `--vault`, or null (design log section 38: the journal then lives in the vault). */
export function vaultRoot(argv: string[] = process.argv.slice(2)): string | null {
    const v = readArg(argv, '--vault');
    return v ? path.resolve(expandHome(v)) : null;
}

/** The plugin's "Journal folder" setting (safe vault-relative folder), else its default. */
export function vaultJournalFolder(vaultRoot: string): string {
    try {
        const cfg = JSON.parse(fs.readFileSync(path.join(vaultRoot, '.obsidian', 'plugins', 'whatchadoin', 'data.json'), 'utf8'));
        const p = typeof cfg?.journalFolder === 'string' ? cfg.journalFolder.trim().replace(/^\/+|\/+$/g, '') : '';
        if (p && !p.split('/').some((seg: string) => seg === '..' || seg === '.' || !seg)) return p;
    } catch { /* no plugin settings yet: use the default */ }
    return 'whatchadoin_journal';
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
export function assertStatePayload(s: any): asserts s is WhatchadoinState {
    const fail = (why: string) => { throw new Error(`Refusing to write a non-state payload (${why}).`); };
    if (!s || typeof s !== 'object' || Array.isArray(s)) fail('not an object');
    if (!Array.isArray(s.routines) || s.routines.length === 0) fail('routines missing or empty');
    if (typeof s.activeRoutineId !== 'string') fail('activeRoutineId missing');
    for (const k of ['plans', 'goals', 'tasks', 'coins', 'settings'] as const) {
        if (!s[k] || typeof s[k] !== 'object') fail(`${k} missing`);
    }
    if (!Array.isArray(s.goals.life) || !Array.isArray(s.goals.money)) fail('goals.life/money not arrays');
    if (!Array.isArray(s.tasks.quick)) fail('tasks.quick not an array');
    if (!Array.isArray(s.counters)) fail('counters not an array');
}

/** Atomic write: temp file in the same folder, then rename. */
function writeAtomic(filePath: string, data: string): void {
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

export const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export type DayOfWeek = typeof DAYS_OF_WEEK[number];

export function getTodayDateStr(): string {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

export function formatDate(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/** JS/app numeric convention: 0=Sunday, 1=Monday ... 6=Saturday. */
const NUMERIC_DAYS: DayOfWeek[] = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Accepts 'Monday', 'mon', 'MON', 1 or '1' (0=Sunday..6=Saturday) and returns the full weekday name the app reads. */
export function normalizeDayName(day: string | number | null | undefined): DayOfWeek | null {
    if (day === null || day === undefined) return null;
    const s = String(day).trim().toLowerCase();
    if (!s) return null;
    if (/^[0-6]$/.test(s)) return NUMERIC_DAYS[Number(s)]!;
    if (s.length < 2) return null; // 't' / 's' are ambiguous
    for (const d of DAYS_OF_WEEK) {
        if (d.toLowerCase().startsWith(s.slice(0, 3))) {
            return d;
        }
    }
    return null;
}

/**
 * The app reads `dayMapping['Monday']` (full weekday names). Older/default states may hold numeric keys (0=Sun..6=Sat)
 * or short/lowercase names. Returns a copy keyed by full weekday names only; a name key wins over a numeric one.
 */
export function normalizeDayMapping(mapping: Record<string, string> | null | undefined): Record<string, string> {
    const out: Record<string, string> = {};
    if (!mapping || typeof mapping !== 'object') return out;
    const entries = Object.entries(mapping);
    // numeric / short keys first, full names last so they win
    entries.sort(([a], [b]) => Number(DAYS_OF_WEEK.includes(a as DayOfWeek)) - Number(DAYS_OF_WEEK.includes(b as DayOfWeek)));
    for (const [k, v] of entries) {
        const day = normalizeDayName(k);
        if (day && typeof v === 'string') out[day] = v;
    }
    return out;
}

export function parseTimeStringToMinutes(val: string | number): number {
    if (typeof val === 'number') {
        return Math.max(0, Math.min(1439, Math.round(val)));
    }
    if (!val) return 0;
    const str = String(val).trim().toLowerCase();

    if (/^\d+$/.test(str)) {
        return Math.max(0, Math.min(1439, parseInt(str, 10)));
    }

    const isPm = /pm/i.test(str);
    const isAm = /am/i.test(str);
    const cleaned = str.replace(/[apm\s]/gi, '');

    if (cleaned.includes(':')) {
        const parts = cleaned.split(':');
        let h = parseInt(parts[0] || '0', 10);
        const m = parseInt(parts[1] || '0', 10);
        if (isPm && h < 12) h += 12;
        if (isAm && h === 12) h = 0;
        return Math.max(0, Math.min(1439, (h * 60) + m));
    }

    let h = parseInt(cleaned || '0', 10);
    if (isPm && h < 12) h += 12;
    if (isAm && h === 12) h = 0;
    return Math.max(0, Math.min(1439, h * 60));
}

export function formatMinutesToTime(minutes: number): string {
    const h = Math.floor(minutes / 60) % 24;
    const m = (minutes % 60).toString().padStart(2, '0');
    const ampm = h >= 12 ? 'PM' : 'AM';
    const displayH = h % 12 === 0 ? 12 : h % 12;
    return `${displayH}:${m} ${ampm}`;
}

export { type WhatchadoinState } from './types.ts';

export function normalizeLoadedState(parsed: any): WhatchadoinState {
    const nowIso = new Date().toISOString();
    const memos = parsed?.plans ?? parsed?.memos; // saved as 'plans'; 'memos' read too for the later key rename (tasks/open/2026-12-02_memo-state-key-rename.md)
    const isNested = memos && typeof memos === 'object' && memos.byRoutine !== undefined;

    if (isNested) {
        return {
            version: parsed.version || 1,
            updatedAt: parsed.updatedAt || nowIso,
            revision: typeof parsed.revision === 'number' ? parsed.revision : 1,
            ...(typeof parsed.lineage === 'string' && parsed.lineage ? { lineage: parsed.lineage } : {}),
            activeRoutineId: parsed.activeRoutineId || (parsed.routines?.[0]?.id ?? 'routine-1'),
            routines: Array.isArray(parsed.routines) ? parsed.routines : [],
            plans: {
                byRoutine: memos.byRoutine || {},
                foldersByRoutine: memos.foldersByRoutine || {},
                lifePlans: Array.isArray(memos.lifePlans) ? memos.lifePlans : Array.isArray(memos.lifeMemos) ? memos.lifeMemos : [],
                lifeFolders: Array.isArray(memos.lifeFolders) ? memos.lifeFolders : []
            },
            goals: {
                life: Array.isArray(parsed.goals?.life) ? parsed.goals.life : [],
                money: Array.isArray(parsed.goals?.money) ? parsed.goals.money : []
            },
            tasks: {
                quick: Array.isArray(parsed.tasks?.quick) ? parsed.tasks.quick : []
            },
            counters: Array.isArray(parsed.counters) ? parsed.counters : [],
            milestones: parsed.milestones && typeof parsed.milestones === 'object' ? parsed.milestones : {},
            ...(parsed.milestonesDone && typeof parsed.milestonesDone === 'object' ? { milestonesDone: parsed.milestonesDone } : {}),
            coins: {
                entries: Array.isArray(parsed.coins?.entries) ? parsed.coins.entries : [],
                targets: parsed.coins?.targets && typeof parsed.coins.targets === 'object' ? parsed.coins.targets : {}
            },
            quotes: Array.isArray(parsed.quotes) ? parsed.quotes : [],
            settings: {
                currency: parsed.settings?.currency || 'USD',
                aiConfig: parsed.settings?.aiConfig || {}
            },
            contentDispatch: parsed.contentDispatch !== undefined ? parsed.contentDispatch : null
        };
    }

    // Convert legacy flat schema to canonical schema
    return {
        version: 1,
        updatedAt: nowIso,
        revision: 1,
        activeRoutineId: parsed.activeRoutineId || (parsed.routines?.[0]?.id ?? 'routine-1'),
        routines: Array.isArray(parsed.routines) ? parsed.routines : [],
        plans: {
            byRoutine: parsed.allPlans || {},
            foldersByRoutine: parsed.allFolders || {},
            lifePlans: Array.isArray(parsed.lifePlans) ? parsed.lifePlans : [],
            lifeFolders: Array.isArray(parsed.lifeFolders) ? parsed.lifeFolders : []
        },
        goals: {
            life: Array.isArray(parsed.lifeGoals) ? parsed.lifeGoals : [],
            money: Array.isArray(parsed.moneyGoals) ? parsed.moneyGoals : []
        },
        tasks: {
            quick: Array.isArray(parsed.quickTasks) ? parsed.quickTasks : []
        },
        counters: Array.isArray(parsed.counters) ? parsed.counters : [],
        milestones: parsed.milestones && typeof parsed.milestones === 'object' ? parsed.milestones : {},
        coins: {
            entries: Array.isArray(parsed.coinsEntries) ? parsed.coinsEntries : [],
            targets: parsed.coinsTargets && typeof parsed.coinsTargets === 'object' ? parsed.coinsTargets : {}
        },
        quotes: Array.isArray(parsed.quotes) ? parsed.quotes : [],
        settings: {
            currency: parsed.currency || 'USD',
            aiConfig: parsed.aiConfig || {}
        },
        contentDispatch: parsed.contentDispatch !== undefined ? parsed.contentDispatch : null
    };
}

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

        // Default empty state
        this.state = {
            version: 1,
            updatedAt: new Date().toISOString(),
            revision: 1,
            routines: [{
                id: 'routine-1',
                name: 'Routine 1',
                desc: 'Default Routine',
                start: getTodayDateStr(),
                end: '',
                routineGoals: [],
                habits: [],
                templates: [{ id: 't1', name: 'Default Template', blocks: [] }],
                activeTemplateId: 't1',
                dayMapping: {
                    Monday: 't1', Tuesday: 't1', Wednesday: 't1', Thursday: 't1',
                    Friday: 't1', Saturday: 't1', Sunday: 't1'
                },
                timeLogs: {},
                dailyLogs: {},
                habitProgress: {},
                habitBundles: []
            }],
            activeRoutineId: 'routine-1',
            plans: {
                byRoutine: {},
                foldersByRoutine: {},
                lifePlans: [],
                lifeFolders: []
            },
            goals: {
                life: [],
                money: []
            },
            tasks: {
                quick: []
            },
            counters: [],
            milestones: {},
            coins: {
                entries: [],
                targets: {}
            },
            quotes: [],
            settings: {
                currency: 'USD',
                aiConfig: {}
            },
            contentDispatch: null
        };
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
            writeAtomic(STATE_FILE_PATH, JSON.stringify(this.state, null, 2));
            const stat = fs.statSync(STATE_FILE_PATH);
            this.lastMtime = stat.mtimeMs;
            this.baseStamp = stampOf(this.state);

            // Notify save listeners (e.g. background Gist sync)
            this.saveListeners.forEach(fn => {
                try { fn(); } catch (err) { console.error('[Store] onSave error:', err); }
            });
        } catch (e) {
            console.error('[Store] Failed to save state file:', e);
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
        writeAtomic(STATE_FILE_PATH, JSON.stringify(next, null, 2));
        this.state = next;
        this.lastMtime = fs.statSync(STATE_FILE_PATH).mtimeMs;
        this.baseStamp = stampOf(next);
    }

    // Getters and Mutators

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

    public getQuotes(): QuoteItem[] {
        return this.getState().quotes;
    }

    public setQuotes(quotes: QuoteItem[]): void {
        this.getState().quotes = quotes;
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

    public getDispatch(): any {
        return this.getState().contentDispatch;
    }

    public setDispatch(dispatch: any): void {
        this.getState().contentDispatch = dispatch;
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

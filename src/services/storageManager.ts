import {
    type WhatchadoinState,
    type Routine,
    type LifeGoal,
    type MoneyGoal,
    type QuickTask,
    type NoteItem,
    type FolderItem,
    type QuoteItem,
    type AIConfig,
    createDefaultState,
    STORAGE_KEYS,
    SYNC_TIMINGS,
    API_ENDPOINTS
} from '../types/schema';
import type { CounterItem } from '../types/counter';
import type { CoinsEntry } from '../types/coins';
import { normalizeMemos, sanitizeRoutine } from '../utils';
import { hasSecrets, stripSecrets } from './aiConfigStore';
import { toast } from '../utils/toast';

type StateListener = (state: WhatchadoinState) => void;

/** A legacy key's JSON when it is a list, else undefined: the bridge never stores a non-list where a list belongs. */
const listOf = (json: string): any[] | undefined => { const v = JSON.parse(json); return Array.isArray(v) ? v : undefined; };

/**
 * Optional file host injected by a shell (e.g. the Obsidian plugin) as window.__WHATCHADOIN_HOST__.
 * When present, the state file it manages is the source of truth instead of the /api/state dev bridge.
 */
export interface WhatchadoinHost {
    read(): Promise<string | null>;
    write(json: string): Promise<void>;
    onChange?(cb: () => void): () => void;
}

const LIVE_REFRESH_MS = 3_000;
const LEGACY_DATA_KEYS = new Set([
    'whatchadoin_routines', 'whatchadoin_active_routine_id', 'whatchadoin_life_goals', 'whatchadoin_money_goals',
    'whatchadoin_quick_tasks', 'whatchadoin_counters', 'whatchadoin_milestones', 'whatchadoin_coins_entries',
    'whatchadoin_coins_targets', 'whatchadoin_quotes', 'whatchadoin_currency', 'whatchadoin_ai_config',
    'whatchadoin_content_dispatch', 'whatchadoin_life_plans', 'whatchadoin_life_plans_folders'
]);
const BASE_REVISION_KEY = 'whatchadoin_base_revision';
const BASE_UPDATED_KEY = 'whatchadoin_base_updated_at';
const CONFLICT_BACKUP_KEY = 'whatchadoin_conflict_backup';

const newLineage = (): string =>
    (typeof crypto !== 'undefined' && 'randomUUID' in crypto) ? crypto.randomUUID() : `l-${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** Content equality ignoring the bookkeeping fields. */
const sameContent = (a: WhatchadoinState, b: WhatchadoinState): boolean =>
    JSON.stringify({ ...a, updatedAt: '', revision: 0, lineage: '' }) === JSON.stringify({ ...b, updatedAt: '', revision: 0, lineage: '' });

class StorageManager {
    private state: WhatchadoinState | null = null;
    private listeners = new Set<StateListener>();
    private localApiTimer: ReturnType<typeof setTimeout> | null = null;
    private isInitialized = false;
    private liveRefreshStarted = false;
    private resolveFileReady: () => void = () => {};
    /** Settles once the first read of the state file is done (or at once without a file bridge): state is then the file's, not a stale cache. */
    public readonly fileReady: Promise<void> = new Promise((resolve) => { this.resolveFileReady = resolve; });
    /** Revision of the file as last read from or written to it (null = never synced with the file). */
    private baseRevision: number | null = null;
    /** updatedAt of the file we last read/wrote: two writers can both reach the same revision number, the time tells them apart. */
    private baseUpdatedAt: string | null = null;

    constructor() {
        if (typeof window !== 'undefined') {
            this.init();
        }
    }

    /**
     * Initializes the storage manager:
     * 1. Checks if whatchadoin_state exists.
     * 2. Migrates legacy keys if necessary.
     * 3. Sets up local disk bridge when on localhost.
     */
    public init(): WhatchadoinState {
        if (this.isInitialized && this.state) {
            return this.state;
        }

        if (typeof localStorage === 'undefined') {
            this.state = createDefaultState();
            this.isInitialized = true;
        this.installLegacyKeyBridge();
            return this.state;
        }

        const raw = localStorage.getItem(STORAGE_KEYS.STATE);

        if (raw) {
            try {
                const parsed = JSON.parse(raw);
                this.state = this.ensureValidState(parsed);
            } catch (e) {
                console.error('[StorageManager] Failed to parse whatchadoin_state:', e);
                this.state = this.migrateLegacyStorage();
            }
        } else {
            this.state = this.migrateLegacyStorage();
        }

        this.isInitialized = true;
        this.installLegacyKeyBridge();
        try {
            const b = localStorage.getItem(BASE_REVISION_KEY);
            this.baseRevision = b !== null && !Number.isNaN(Number(b)) ? Number(b) : null;
            this.baseUpdatedAt = localStorage.getItem(BASE_UPDATED_KEY);
        } catch { /* storage unavailable */ }

        // Hydrate from the state file (host bridge or localhost /api/state) and keep it live
        if (this.hasFileBridge()) {
            this.syncFromLocalDiskIfNewer().catch(err => {
                console.debug('[StorageManager] File bridge sync check:', err?.message);
            }).finally(() => this.resolveFileReady());
            this.startLiveRefresh();
        } else {
            this.resolveFileReady();
        }

        return this.state;
    }

    private getHost(): WhatchadoinHost | null {
        if (typeof window === 'undefined') return null;
        return (window as unknown as { __WHATCHADOIN_HOST__?: WhatchadoinHost }).__WHATCHADOIN_HOST__ || null;
    }

    private hasFileBridge(): boolean {
        return !!this.getHost() || this.isLocalhost();
    }

    /** Reads the state file via the host if present, else the dev bridge. Null when unavailable. */
    private async readDisk(): Promise<WhatchadoinState | null> {
        try {
            const host = this.getHost();
            if (host) {
                const raw = await host.read();
                return raw ? JSON.parse(raw) : null;
            }
            const res = await fetch(API_ENDPOINTS.STATE, { cache: 'no-store' });
            return res.ok ? await res.json() : null;
        } catch {
            return null;
        }
    }

    private async writeDisk(state: WhatchadoinState): Promise<void> {
        const host = this.getHost();
        if (host) {
            await host.write(JSON.stringify(state, null, 2));
            return;
        }
        const res = await fetch(API_ENDPOINTS.STATE, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(state)
        });
        // A refused write must not advance the base revision, or the next pull would drop the edit.
        if (!res.ok) throw new Error(`State write refused (${res.status})`);
    }

    /** Pulls the file on a timer, on focus, and on host change events. Disk wins when its revision is newer. */
    private startLiveRefresh(): void {
        if (this.liveRefreshStarted || typeof window === 'undefined') return;
        this.liveRefreshStarted = true;
        const pull = () => { this.syncFromLocalDiskIfNewer().catch(() => {}); };
        const host = this.getHost();
        // A host with change events (the plugin) pushes changes to us; poll only on the dev bridge, and not while hidden.
        if (!host?.onChange) {
            setInterval(() => { if (document.visibilityState !== 'hidden') pull(); }, LIVE_REFRESH_MS);
        }
        window.addEventListener('focus', pull);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') pull();
        });
        host?.onChange?.(pull);
    }

    private isLocalhost(): boolean {
        if (typeof window === 'undefined') return false;
        const host = window.location.hostname;
        return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local');
    }

    /**
     * Ensures any loaded object adheres to the WhatchadoinState interface with all fields present.
     */
    /** An aiConfig with keys found in an old state (localStorage or file), kept in memory for one-time adoption. */
    private legacyAIConfig: unknown = null;

    /** Returns (once) the keyed aiConfig found in old data so aiConfigStore can adopt it. */
    public takeLegacyAIConfig(): unknown {
        const c = this.legacyAIConfig;
        this.legacyAIConfig = null;
        return c;
    }

    private ensureValidState(raw: any): WhatchadoinState {
        if (hasSecrets(raw?.settings?.aiConfig)) this.legacyAIConfig = raw.settings.aiConfig;
        const defaultState = createDefaultState();
        if (!raw || typeof raw !== 'object') return defaultState;

        const routines = Array.isArray(raw.routines) && raw.routines.length > 0
            ? raw.routines.map(sanitizeRoutine)
            : defaultState.routines;

        const activeRoutineId = raw.activeRoutineId && routines.some((r: Routine) => r.id === raw.activeRoutineId)
            ? raw.activeRoutineId
            : routines[0].id;

        return {
            version: raw.version || 1,
            updatedAt: raw.updatedAt || new Date().toISOString(),
            revision: typeof raw.revision === 'number' ? raw.revision : 1,
            ...(typeof raw.lineage === 'string' && raw.lineage ? { lineage: raw.lineage } : {}),
            activeRoutineId,
            routines,
            plans: normalizeMemos(raw),
            goals: {
                life: Array.isArray(raw.goals?.life) ? raw.goals.life : [],
                money: Array.isArray(raw.goals?.money) ? raw.goals.money : []
            },
            tasks: {
                quick: Array.isArray(raw.tasks?.quick) ? raw.tasks.quick : []
            },
            counters: Array.isArray(raw.counters) ? raw.counters : [],
            milestones: raw.milestones && typeof raw.milestones === 'object' ? raw.milestones : {},
            ...(raw.milestonesDone && typeof raw.milestonesDone === 'object' ? { milestonesDone: raw.milestonesDone } : {}),
            coins: {
                entries: Array.isArray(raw.coins?.entries) ? raw.coins.entries : [],
                targets: raw.coins?.targets && typeof raw.coins.targets === 'object' ? raw.coins.targets : {}
            },
            quotes: Array.isArray(raw.quotes) ? raw.quotes : [],
            settings: {
                currency: raw.settings?.currency || 'USD',
                // API keys never live in the state file (see aiConfigStore); blank any old ones here.
                aiConfig: stripSecrets(raw.settings?.aiConfig || {})
            },
            contentDispatch: raw.contentDispatch !== undefined ? raw.contentDispatch : null
        };
    }

    /**
     * One-Time Legacy Migration Engine:
     * Collects individual legacy keys, packs them into WhatchadoinState, saves to whatchadoin_state,
     * and purges legacy keys immediately.
     */
    public migrateLegacyStorage(): WhatchadoinState {
        const state = createDefaultState();

        if (typeof localStorage === 'undefined') {
            return state;
        }

        // 1. Routines
        const savedRoutines = localStorage.getItem('whatchadoin_routines');
        if (savedRoutines) {
            try {
                const parsed = JSON.parse(savedRoutines);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    state.routines = parsed.map(sanitizeRoutine);
                }
            } catch {}
        }

        // 2. Active Routine ID
        const savedActiveId = localStorage.getItem('whatchadoin_active_routine_id');
        if (savedActiveId && state.routines.some(r => r.id === savedActiveId)) {
            state.activeRoutineId = savedActiveId;
        } else if (state.routines.length > 0 && state.routines[0]) {
            state.activeRoutineId = state.routines[0].id;
        }

        // 3. Life & Money Goals
        try {
            const lg = localStorage.getItem('whatchadoin_life_goals');
            if (lg) state.goals.life = JSON.parse(lg);
            const mg = localStorage.getItem('whatchadoin_money_goals');
            if (mg) state.goals.money = JSON.parse(mg);
        } catch {}

        // 4. Quick Tasks
        try {
            const qt = localStorage.getItem('whatchadoin_quick_tasks');
            if (qt) state.tasks.quick = JSON.parse(qt);
        } catch {}

        // 5. Counters
        try {
            const ct = localStorage.getItem('whatchadoin_counters');
            if (ct) state.counters = JSON.parse(ct);
        } catch {}

        // 6. Milestones
        try {
            const ms = localStorage.getItem('whatchadoin_milestones');
            if (ms) state.milestones = JSON.parse(ms);
        } catch {}

        // 7. Coins
        try {
            const ce = localStorage.getItem('whatchadoin_coins_entries');
            if (ce) state.coins.entries = JSON.parse(ce);
            const ct = localStorage.getItem('whatchadoin_coins_targets');
            if (ct) state.coins.targets = JSON.parse(ct);
        } catch {}

        // 8. Quotes
        try {
            const q = localStorage.getItem('whatchadoin_quotes');
            if (q) state.quotes = JSON.parse(q);
        } catch {}

        // 9. Settings
        try {
            const cur = localStorage.getItem('whatchadoin_currency');
            if (cur) state.settings.currency = cur;
            const ai = localStorage.getItem('whatchadoin_ai_config');
            if (ai) {
                const parsedAI = JSON.parse(ai);
                if (hasSecrets(parsedAI)) this.legacyAIConfig = parsedAI;
                state.settings.aiConfig = stripSecrets(parsedAI);
            }
        } catch {}

        // 10. Content Dispatch
        try {
            const cd = localStorage.getItem('whatchadoin_content_dispatch');
            if (cd) state.contentDispatch = JSON.parse(cd);
        } catch {}

        // 11. Memos & Folders (gather routine-specific and life memos)
        try {
            const lp = localStorage.getItem('whatchadoin_life_plans');
            if (lp) state.plans.lifePlans = JSON.parse(lp);
            const lpf = localStorage.getItem('whatchadoin_life_plans_folders');
            if (lpf) state.plans.lifeFolders = JSON.parse(lpf);

            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (!key) continue;

                if (key.startsWith('whatchadoin_plans_folders_')) {
                    const rId = key.replace('whatchadoin_plans_folders_', '');
                    const val = localStorage.getItem(key);
                    if (val) state.plans.foldersByRoutine[rId] = JSON.parse(val);
                } else if (key.startsWith('whatchadoin_plans_') && key !== 'whatchadoin_plans_folders') {
                    const rId = key.replace('whatchadoin_plans_', '');
                    const val = localStorage.getItem(key);
                    if (val) state.plans.byRoutine[rId] = JSON.parse(val);
                }
            }
        } catch {}

        // Save packed state
        localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(state));

        // Purge legacy individual keys immediately (preserving metadata keys)
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key) continue;
            if (this.isLegacyDataKey(key)) {
                keysToRemove.push(key);
            }
        }
        // Never delete what could not be read: a key whose JSON failed to parse above stays, so nothing is lost silently.
        const PLAIN = new Set(['whatchadoin_active_routine_id', 'whatchadoin_currency']);
        const unreadable = keysToRemove.filter(k => {
            if (PLAIN.has(k)) return false;
            try { JSON.parse(localStorage.getItem(k) || 'null'); return false; } catch { return true; }
        });
        if (unreadable.length) console.warn('[StorageManager] Kept old keys that could not be read during migration:', unreadable);
        keysToRemove.filter(k => !unreadable.includes(k)).forEach(k => localStorage.removeItem(k));

        return state;
    }

    /**
     * The old per-field keys the bridge maps onto the state (exactly what getLegacyKeyValue/setLegacyKeyValue serve).
     * An explicit list (2026-12-07 audit): the old rule "every whatchadoin_* key is legacy" swallowed real settings
     * such as the theme, and the migration then deleted keys it did not understand.
     */
    private isLegacyDataKey(key: string): boolean {
        return LEGACY_DATA_KEYS.has(key) || key.startsWith('whatchadoin_plans_');
    }

    private installLegacyKeyBridge(): void {
        if (typeof localStorage === 'undefined' || (window as any).__whatchadoin_bridge_installed) return;
        (window as any).__whatchadoin_bridge_installed = true;

        const originalGetItem = localStorage.getItem.bind(localStorage);
        const originalSetItem = localStorage.setItem.bind(localStorage);
        const originalRemoveItem = localStorage.removeItem.bind(localStorage);

        localStorage.getItem = (key: string): string | null => {
            if (this.isLegacyDataKey(key)) {
                return this.getLegacyKeyValue(key);
            }
            return originalGetItem(key);
        };

        localStorage.setItem = (key: string, value: string): void => {
            if (this.isLegacyDataKey(key)) {
                this.setLegacyKeyValue(key, value);
                return;
            }
            originalSetItem(key, value);
        };

        localStorage.removeItem = (key: string): void => {
            if (this.isLegacyDataKey(key)) {
                this.removeLegacyKeyValue(key);
                return;
            }
            originalRemoveItem(key);
        };
    }

    private getLegacyKeyValue(key: string): string | null {
        const state = this.getState();
        if (key === 'whatchadoin_routines') return JSON.stringify(state.routines);
        if (key === 'whatchadoin_active_routine_id') return state.activeRoutineId;
        if (key === 'whatchadoin_life_goals') return JSON.stringify(state.goals.life);
        if (key === 'whatchadoin_money_goals') return JSON.stringify(state.goals.money);
        if (key === 'whatchadoin_quick_tasks') return JSON.stringify(state.tasks.quick);
        if (key === 'whatchadoin_counters') return JSON.stringify(state.counters);
        if (key === 'whatchadoin_milestones') return JSON.stringify(state.milestones);
        if (key === 'whatchadoin_coins_entries') return JSON.stringify(state.coins.entries);
        if (key === 'whatchadoin_coins_targets') return JSON.stringify(state.coins.targets);
        if (key === 'whatchadoin_quotes') return JSON.stringify(state.quotes);
        if (key === 'whatchadoin_currency') return state.settings.currency;
        if (key === 'whatchadoin_ai_config') return JSON.stringify(state.settings.aiConfig);
        if (key === 'whatchadoin_content_dispatch') return JSON.stringify(state.contentDispatch);
        if (key === 'whatchadoin_life_plans') return JSON.stringify(state.plans.lifePlans);
        if (key === 'whatchadoin_life_plans_folders') return JSON.stringify(state.plans.lifeFolders);
        if (key.startsWith('whatchadoin_plans_folders_')) {
            const rId = key.replace('whatchadoin_plans_folders_', '');
            return JSON.stringify(state.plans.foldersByRoutine[rId] || []);
        }
        if (key.startsWith('whatchadoin_plans_')) {
            const rId = key.replace('whatchadoin_plans_', '');
            return JSON.stringify(state.plans.byRoutine[rId] || []);
        }
        return null;
    }

    private setLegacyKeyValue(key: string, value: string): void {
        try {
            if (key === 'whatchadoin_routines') {
                const v = listOf(value);
                if (v) this.updateRoutines(v); // never wipe routines with a non-list
            } else if (key === 'whatchadoin_active_routine_id') {
                this.setActiveRoutineId(value);
            } else if (key === 'whatchadoin_life_goals') {
                { const v = listOf(value); if (v) this.updateLifeGoals(v); }
            } else if (key === 'whatchadoin_money_goals') {
                { const v = listOf(value); if (v) this.updateMoneyGoals(v); }
            } else if (key === 'whatchadoin_quick_tasks') {
                { const v = listOf(value); if (v) this.updateQuickTasks(v); }
            } else if (key === 'whatchadoin_counters') {
                { const v = listOf(value); if (v) this.updateCounters(v); }
            } else if (key === 'whatchadoin_milestones') {
                this.updateMilestones(JSON.parse(value));
            } else if (key === 'whatchadoin_coins_entries') {
                { const v = listOf(value); if (v) this.updateCoinsEntries(v); }
            } else if (key === 'whatchadoin_coins_targets') {
                this.updateCoinsTargets(JSON.parse(value));
            } else if (key === 'whatchadoin_quotes') {
                { const v = listOf(value); if (v) this.updateQuotes(v); }
            } else if (key === 'whatchadoin_currency') {
                this.updateSettings({ currency: value });
            } else if (key === 'whatchadoin_ai_config') {
                this.updateSettings({ aiConfig: JSON.parse(value) });
            } else if (key === 'whatchadoin_content_dispatch') {
                this.updateContentDispatch(JSON.parse(value));
            } else if (key === 'whatchadoin_life_plans') {
                { const v = listOf(value); if (v) this.updateLifeMemos(v); }
            } else if (key === 'whatchadoin_life_plans_folders') {
                this.updateState(prev => ({
                    ...prev,
                    plans: { ...prev.plans, lifeFolders: listOf(value) ?? prev.plans.lifeFolders }
                }));
            } else if (key.startsWith('whatchadoin_plans_folders_')) {
                const rId = key.replace('whatchadoin_plans_folders_', '');
                this.updateState(prev => ({
                    ...prev,
                    plans: {
                        ...prev.plans,
                        foldersByRoutine: { ...prev.plans.foldersByRoutine, [rId]: listOf(value) ?? prev.plans.foldersByRoutine[rId] ?? [] }
                    }
                }));
            } else if (key.startsWith('whatchadoin_plans_')) {
                const rId = key.replace('whatchadoin_plans_', '');
                const v = listOf(value);
                if (v) this.updateMemos(rId, v);
            }
        } catch (e) {
            console.error(`[StorageManager] Failed to apply legacy setItem for "${key}":`, e);
        }
    }

    private removeLegacyKeyValue(key: string): void {
        if (key === 'whatchadoin_life_goals') this.updateLifeGoals([]);
        else if (key === 'whatchadoin_money_goals') this.updateMoneyGoals([]);
        else if (key === 'whatchadoin_quick_tasks') this.updateQuickTasks([]);
        else if (key === 'whatchadoin_counters') this.updateCounters([]);
        else if (key === 'whatchadoin_milestones') this.updateMilestones({});
        else if (key === 'whatchadoin_coins_entries') this.updateCoinsEntries([]);
        else if (key === 'whatchadoin_coins_targets') this.updateCoinsTargets({});
        else if (key === 'whatchadoin_quotes') this.updateQuotes([]);
        else if (key === 'whatchadoin_content_dispatch') this.updateContentDispatch(null);
    }

    // Reactive Store Pattern

    public getState(): WhatchadoinState {
        if (!this.state) {
            return this.init();
        }
        return this.state;
    }

    public updateState(updater: (prev: WhatchadoinState) => WhatchadoinState): WhatchadoinState {
        const current = this.getState();
        // Deep snapshot before updater runs to prevent in-place mutation comparison bug
        const prevJson = JSON.stringify({ ...current, updatedAt: '', revision: 0 });
        const nextState = updater(current);
        const nextJson = JSON.stringify({ ...nextState, updatedAt: '', revision: 0 });

        // Bail out if data didn't actually change (ignore updatedAt and revision for comparison)
        if (prevJson === nextJson) {
            return current;
        }

        // Update revision and updatedAt timestamp
        nextState.updatedAt = new Date().toISOString();
        nextState.revision = (nextState.revision || 1) + 1;

        this.state = nextState;

        if (typeof localStorage !== 'undefined') {
            try {
                localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(nextState));
                localStorage.setItem(STORAGE_KEYS.HAS_UNPUSHED, 'true');
                localStorage.setItem(STORAGE_KEYS.LAST_MODIFIED_AT, nextState.updatedAt);
            } catch (e) {
                console.error('[StorageManager] Failed to persist state to localStorage:', e);
            }
        }

        // Notify in-memory listeners
        this.notifyListeners(nextState);

        // Localhost Dev Bridge write
        this.queueLocalApiWrite(nextState);

        return nextState;
    }

    public setState(newState: WhatchadoinState, markUnpushed = true): void {
        const validated = this.ensureValidState(newState);
        this.state = validated;

        if (typeof localStorage !== 'undefined') {
            try {
                localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(validated));
                if (markUnpushed) {
                    localStorage.setItem(STORAGE_KEYS.HAS_UNPUSHED, 'true');
                    localStorage.setItem(STORAGE_KEYS.LAST_MODIFIED_AT, validated.updatedAt);
                }
            } catch (e) {
                console.error('[StorageManager] Failed to save state:', e);
            }
        }

        this.notifyListeners(validated);

        if (markUnpushed) {
            this.queueLocalApiWrite(validated);
        }
    }

    public subscribe(listener: StateListener): () => void {
        this.listeners.add(listener);
        // Call immediately with current state
        if (this.state) {
            try {
                listener(this.state);
            } catch (e) {
                console.error('[StorageManager] Listener error on subscribe:', e);
            }
        }
        return () => {
            this.listeners.delete(listener);
        };
    }

    private notifyListeners(state: WhatchadoinState): void {
        this.listeners.forEach(fn => {
            try {
                fn(state);
            } catch (e) {
                console.error('[StorageManager] Error in listener:', e);
            }
        });
    }

    private setBase(revision: number, updatedAt?: string): void {
        this.baseRevision = revision;
        this.baseUpdatedAt = updatedAt || null;
        try {
            localStorage.setItem(BASE_REVISION_KEY, String(revision));
            if (updatedAt) localStorage.setItem(BASE_UPDATED_KEY, updatedAt); else localStorage.removeItem(BASE_UPDATED_KEY);
        } catch { /* storage unavailable */ }
    }

    /** Keeps the losing side of a conflict (latest two) so nothing is lost silently. */
    private backupLocal(reason: string): void {
        const local = this.state;
        if (!local) return;
        try {
            const prev = localStorage.getItem(CONFLICT_BACKUP_KEY);
            if (prev) localStorage.setItem(CONFLICT_BACKUP_KEY + '_prev', prev);
            localStorage.setItem(CONFLICT_BACKUP_KEY, JSON.stringify({ at: new Date().toISOString(), reason, state: local }));
        } catch { /* quota or storage unavailable */ }
        console.warn('[StorageManager] Local edits backed up to localStorage "' + CONFLICT_BACKUP_KEY + '": ' + reason);
    }

    /** True when the file has moved on from what this copy last read or wrote (or is another history). */
    private diskDiverged(disk: WhatchadoinState): boolean {
        const lineageDiffers = !!disk.lineage && !!this.state?.lineage && disk.lineage !== this.state.lineage;
        const timeDiffers = !!this.baseUpdatedAt && !!disk.updatedAt && disk.updatedAt !== this.baseUpdatedAt;
        return lineageDiffers || disk.revision !== this.baseRevision || timeDiffers;
    }

    /** The file wins: back up unsynced local edits (if any differ), then adopt the file. */
    private adoptDisk(disk: WhatchadoinState, reason: string): void {
        const local = this.state;
        const otherHistory = !!local?.lineage && !!disk.lineage && local.lineage !== disk.lineage;
        const hasLocalEdits = !!local && ((local.revision ?? 0) > (this.baseRevision ?? 0) || otherHistory) && !sameContent(local, disk);
        if (hasLocalEdits) this.backupLocal(reason);
        this.setBase(disk.revision as number, disk.updatedAt);
        this.setState(disk, false);
    }

    // Localhost Dev Bridge Integration

    /** Revision the file writer refused last (shown once, never retried). */
    private refusedRevision: number | undefined;

    private queueLocalApiWrite(state: WhatchadoinState): void {
        if (!this.hasFileBridge()) return;

        if (this.localApiTimer) {
            clearTimeout(this.localApiTimer);
        }

        this.localApiTimer = setTimeout(async () => {
            this.localApiTimer = null;
            // Write rule: only write when the file is still exactly what we last read/wrote.
            const disk = await this.readDisk();
            if (disk && typeof disk.revision === 'number' && this.diskDiverged(disk)) {
                console.warn('[StorageManager] File changed underneath a local edit; adopting the file version.');
                this.adoptDisk(disk, 'file changed underneath a local edit');
                return;
            }
            const out = this.state ?? state;
            try {
                if (!out.lineage) out.lineage = disk?.lineage || newLineage();
                await this.writeDisk(out);
                this.setBase(out.revision ?? 0, out.updatedAt);
            } catch (err) {
                // The file was readable a moment ago, so the writer refused this payload. Say so once and never re-queue
                // this revision (it looped every 200 ms, silently); the next edit is a new revision and tries again.
                if (this.refusedRevision !== out.revision) {
                    this.refusedRevision = out.revision;
                    toast(`Not saved to the file: ${err instanceof Error ? err.message : String(err)}`);
                }
                // If the file changed underneath, this pull adopts it (our edit is backed up).
                void this.syncFromLocalDiskIfNewer();
            }
        }, SYNC_TIMINGS.LOCAL_API_DEBOUNCE_MS);
    }

    /** The file is the base: adopt it when it moved or is another history; push ours only when it is exactly what we last synced. */
    public async syncFromLocalDiskIfNewer(): Promise<boolean> {
        if (!this.hasFileBridge()) return false;
        if (this.localApiTimer) return false; // a local write is pending; its guard handles conflicts

        const disk = await this.readDisk();
        if (!disk || typeof disk.revision !== 'number') return false;

        const current = this.getState();
        if (this.diskDiverged(disk)) {
            if (sameContent(current, disk) && !(disk.lineage && current.lineage && disk.lineage !== current.lineage)) {
                this.setBase(disk.revision, disk.updatedAt);
                return false;
            }
            console.log('[StorageManager] Adopted state from file (revision ' + disk.revision + ').');
            this.adoptDisk(disk, 'file differs from the local copy');
            return true;
        }
        // shortcut: a base saved before updatedAt was tracked learns it from the file once (same revision), so this one read is unguarded.
        if (!this.baseUpdatedAt && disk.updatedAt) this.setBase(disk.revision, disk.updatedAt);
        if ((current.revision ?? 0) > disk.revision && current.revision !== this.refusedRevision) {
            this.queueLocalApiWrite(current);
        }
        return false;
    }

    // Granular Mutator Helpers for Seamless Component Migration

    public getRoutines(): Routine[] {
        return this.getState().routines;
    }

    public updateRoutines(updater: Routine[] | ((prev: Routine[]) => Routine[])): void {
        this.updateState(prev => ({
            ...prev,
            routines: typeof updater === 'function' ? updater(prev.routines) : updater
        }));
    }

    public getActiveRoutine(): Routine {
        const state = this.getState();
        const found = state.routines.find(r => r.id === state.activeRoutineId);
        const fallback = state.routines[0] || (createDefaultState().routines[0] as Routine);
        return found || fallback;
    }

    public updateActiveRoutine(updates: Partial<Routine> | ((prev: Routine) => Routine)): void {
        this.updateState(prev => {
            const currentActive = prev.routines.find(r => r.id === prev.activeRoutineId) || prev.routines[0] || (createDefaultState().routines[0] as Routine);
            const updatedActive: Routine = typeof updates === 'function' ? updates(currentActive) : { ...currentActive, ...updates, id: currentActive.id };
            return {
                ...prev,
                routines: prev.routines.map(r => r.id === currentActive.id ? updatedActive : r)
            };
        });
    }

    public setActiveRoutineId(id: string): void {
        this.updateState(prev => ({ ...prev, activeRoutineId: id }));
    }

    public getGoals(): { life: LifeGoal[]; money: MoneyGoal[] } {
        return this.getState().goals;
    }

    public updateLifeGoals(updater: LifeGoal[] | ((prev: LifeGoal[]) => LifeGoal[])): void {
        this.updateState(prev => ({
            ...prev,
            goals: {
                ...prev.goals,
                life: typeof updater === 'function' ? updater(prev.goals.life) : updater
            }
        }));
    }

    public updateMoneyGoals(updater: MoneyGoal[] | ((prev: MoneyGoal[]) => MoneyGoal[])): void {
        this.updateState(prev => ({
            ...prev,
            goals: {
                ...prev.goals,
                money: typeof updater === 'function' ? updater(prev.goals.money) : updater
            }
        }));
    }

    public getQuickTasks(): QuickTask[] {
        return this.getState().tasks.quick;
    }

    public updateQuickTasks(updater: QuickTask[] | ((prev: QuickTask[]) => QuickTask[])): void {
        this.updateState(prev => ({
            ...prev,
            tasks: {
                ...prev.tasks,
                quick: typeof updater === 'function' ? updater(prev.tasks.quick) : updater
            }
        }));
    }

    public getCounters(): CounterItem[] {
        return this.getState().counters;
    }

    public updateCounters(updater: CounterItem[] | ((prev: CounterItem[]) => CounterItem[])): void {
        this.updateState(prev => ({
            ...prev,
            counters: typeof updater === 'function' ? updater(prev.counters) : updater
        }));
    }

    public getCoins(): { entries: CoinsEntry[]; targets: Record<string, number> } {
        return this.getState().coins;
    }

    public updateCoinsEntries(updater: CoinsEntry[] | ((prev: CoinsEntry[]) => CoinsEntry[])): void {
        this.updateState(prev => ({
            ...prev,
            coins: {
                ...prev.coins,
                entries: typeof updater === 'function' ? updater(prev.coins.entries) : updater
            }
        }));
    }

    public updateCoinsTargets(updater: Record<string, number> | ((prev: Record<string, number>) => Record<string, number>)): void {
        this.updateState(prev => ({
            ...prev,
            coins: {
                ...prev.coins,
                targets: typeof updater === 'function' ? updater(prev.coins.targets) : updater
            }
        }));
    }

    public getMilestones(): Record<string, string> {
        return this.getState().milestones;
    }

    public updateMilestones(updater: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>)): void {
        this.updateState(prev => ({
            ...prev,
            milestones: typeof updater === 'function' ? updater(prev.milestones) : updater
        }));
    }

    public updateMilestonesDone(updater: (prev: Record<string, string> | undefined) => Record<string, string>): void {
        this.updateState(prev => ({ ...prev, milestonesDone: updater(prev.milestonesDone) }));
    }

    public getQuotes(): QuoteItem[] {
        return this.getState().quotes;
    }

    public updateQuotes(updater: QuoteItem[] | ((prev: QuoteItem[]) => QuoteItem[])): void {
        this.updateState(prev => ({
            ...prev,
            quotes: typeof updater === 'function' ? updater(prev.quotes) : updater
        }));
    }

    public getMemos(routineId?: string): { routineMemos: NoteItem[]; routineFolders: FolderItem[]; lifeMemos: NoteItem[]; lifeFolders: FolderItem[] } {
        const state = this.getState();
        const rId = routineId || state.activeRoutineId;
        return {
            routineMemos: state.plans.byRoutine[rId] || [],
            routineFolders: state.plans.foldersByRoutine[rId] || [],
            lifeMemos: state.plans.lifePlans,
            lifeFolders: state.plans.lifeFolders
        };
    }

    public updateMemos(routineId: string, notes: NoteItem[], folders?: FolderItem[]): void {
        this.updateState(prev => {
            const nextMemos = { ...prev.plans };
            nextMemos.byRoutine = { ...nextMemos.byRoutine, [routineId]: notes };
            if (folders) {
                nextMemos.foldersByRoutine = { ...nextMemos.foldersByRoutine, [routineId]: folders };
            }
            return { ...prev, plans: nextMemos };
        });
    }

    public updateLifeMemos(notes: NoteItem[], folders?: FolderItem[]): void {
        this.updateState(prev => {
            const nextMemos = { ...prev.plans, lifePlans: notes };
            if (folders) {
                nextMemos.lifeFolders = folders;
            }
            return { ...prev, plans: nextMemos };
        });
    }

    public getSettings(): { currency: string; aiConfig: AIConfig } {
        return this.getState().settings;
    }

    public updateSettings(updates: Partial<{ currency: string; aiConfig: AIConfig }>): void {
        const safe = updates.aiConfig ? { ...updates, aiConfig: stripSecrets(updates.aiConfig) } : updates;
        this.updateState(prev => ({
            ...prev,
            settings: {
                ...prev.settings,
                ...safe
            }
        }));
    }

    public getContentDispatch(): any {
        return this.getState().contentDispatch;
    }

    public updateContentDispatch(dispatch: any): void {
        this.updateState(prev => ({
            ...prev,
            contentDispatch: dispatch
        }));
    }
}

export const storageManager = new StorageManager();

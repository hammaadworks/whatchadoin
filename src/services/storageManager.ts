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
import { sanitizeRoutine } from '../utils';

type StateListener = (state: WhatchadoinState) => void;

class StorageManager {
    private state: WhatchadoinState | null = null;
    private listeners = new Set<StateListener>();
    private localApiTimer: ReturnType<typeof setTimeout> | null = null;
    private isInitialized = false;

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

        // Try hydrating from localhost /api/state if available and running in local dev
        if (this.isLocalhost()) {
            this.syncFromLocalDiskIfNewer().catch(err => {
                // Silent fail if local api isn't active
                console.debug('[StorageManager] Localhost sync check:', err?.message);
            });
        }

        return this.state;
    }

    private isLocalhost(): boolean {
        if (typeof window === 'undefined') return false;
        const host = window.location.hostname;
        return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local');
    }

    /**
     * Ensures any loaded object adheres to the WhatchadoinState interface with all fields present.
     */
    private ensureValidState(raw: any): WhatchadoinState {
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
            activeRoutineId,
            routines,
            plans: {
                byRoutine: raw.plans?.byRoutine || {},
                foldersByRoutine: raw.plans?.foldersByRoutine || {},
                lifePlans: Array.isArray(raw.plans?.lifePlans) ? raw.plans.lifePlans : [],
                lifeFolders: Array.isArray(raw.plans?.lifeFolders) ? raw.plans.lifeFolders : []
            },
            goals: {
                life: Array.isArray(raw.goals?.life) ? raw.goals.life : [],
                money: Array.isArray(raw.goals?.money) ? raw.goals.money : []
            },
            tasks: {
                quick: Array.isArray(raw.tasks?.quick) ? raw.tasks.quick : []
            },
            counters: Array.isArray(raw.counters) ? raw.counters : [],
            milestones: raw.milestones && typeof raw.milestones === 'object' ? raw.milestones : {},
            coins: {
                entries: Array.isArray(raw.coins?.entries) ? raw.coins.entries : [],
                targets: raw.coins?.targets && typeof raw.coins.targets === 'object' ? raw.coins.targets : {}
            },
            quotes: Array.isArray(raw.quotes) ? raw.quotes : [],
            settings: {
                currency: raw.settings?.currency || 'USD',
                aiConfig: raw.settings?.aiConfig || {}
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
            if (ai) state.settings.aiConfig = JSON.parse(ai);
        } catch {}

        // 10. Content Dispatch
        try {
            const cd = localStorage.getItem('whatchadoin_content_dispatch');
            if (cd) state.contentDispatch = JSON.parse(cd);
        } catch {}

        // 11. Plans & Folders (gather routine-specific and life plans)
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
        keysToRemove.forEach(k => localStorage.removeItem(k));

        return state;
    }

    private isLegacyDataKey(key: string): boolean {
        if (!key.startsWith('whatchadoin_')) return false;

        // Metadata keys to PRESERVE
        const preserved = new Set<string>([
            STORAGE_KEYS.STATE,
            STORAGE_KEYS.SYNC_CONFIG,
            STORAGE_KEYS.LAST_SYNCED_AT,
            STORAGE_KEYS.LAST_MODIFIED_AT,
            STORAGE_KEYS.LAST_SYNC_ERROR,
            STORAGE_KEYS.HAS_UNPUSHED,
            STORAGE_KEYS.FORCE_SYNC_PUSH,
            'whatchadoin_gist_token',
            'whatchadoin_gist_id',
            'whatchadoin_gist_filename',
            'whatchadoin_voice_muted'
        ]);

        return !preserved.has(key);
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
                const parsed = JSON.parse(value);
                this.updateRoutines(Array.isArray(parsed) ? parsed : []);
            } else if (key === 'whatchadoin_active_routine_id') {
                this.setActiveRoutineId(value);
            } else if (key === 'whatchadoin_life_goals') {
                this.updateLifeGoals(JSON.parse(value));
            } else if (key === 'whatchadoin_money_goals') {
                this.updateMoneyGoals(JSON.parse(value));
            } else if (key === 'whatchadoin_quick_tasks') {
                this.updateQuickTasks(JSON.parse(value));
            } else if (key === 'whatchadoin_counters') {
                this.updateCounters(JSON.parse(value));
            } else if (key === 'whatchadoin_milestones') {
                this.updateMilestones(JSON.parse(value));
            } else if (key === 'whatchadoin_coins_entries') {
                this.updateCoinsEntries(JSON.parse(value));
            } else if (key === 'whatchadoin_coins_targets') {
                this.updateCoinsTargets(JSON.parse(value));
            } else if (key === 'whatchadoin_quotes') {
                this.updateQuotes(JSON.parse(value));
            } else if (key === 'whatchadoin_currency') {
                this.updateSettings({ currency: value });
            } else if (key === 'whatchadoin_ai_config') {
                this.updateSettings({ aiConfig: JSON.parse(value) });
            } else if (key === 'whatchadoin_content_dispatch') {
                this.updateContentDispatch(JSON.parse(value));
            } else if (key === 'whatchadoin_life_plans') {
                this.updateLifePlans(JSON.parse(value));
            } else if (key === 'whatchadoin_life_plans_folders') {
                this.updateState(prev => ({
                    ...prev,
                    plans: { ...prev.plans, lifeFolders: JSON.parse(value) }
                }));
            } else if (key.startsWith('whatchadoin_plans_folders_')) {
                const rId = key.replace('whatchadoin_plans_folders_', '');
                this.updateState(prev => ({
                    ...prev,
                    plans: {
                        ...prev.plans,
                        foldersByRoutine: { ...prev.plans.foldersByRoutine, [rId]: JSON.parse(value) }
                    }
                }));
            } else if (key.startsWith('whatchadoin_plans_')) {
                const rId = key.replace('whatchadoin_plans_', '');
                this.updatePlans(rId, JSON.parse(value));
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

        // Broadcast DOM custom event for loose coupling across existing components
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('whatchadoin_state_updated', { detail: state }));
        }
    }

    // Localhost Dev Bridge Integration

    private queueLocalApiWrite(state: WhatchadoinState): void {
        if (!this.isLocalhost()) return;

        if (this.localApiTimer) {
            clearTimeout(this.localApiTimer);
        }

        this.localApiTimer = setTimeout(() => {
            fetch(API_ENDPOINTS.STATE, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(state)
            }).then(res => {
                if (!res.ok) {
                    console.debug('[StorageManager] Localhost /api/state write responded with status', res.status);
                }
            }).catch(() => {
                // Silent fail if dev bridge isn't running
            });
        }, SYNC_TIMINGS.LOCAL_API_DEBOUNCE_MS);
    }

    public async syncFromLocalDiskIfNewer(): Promise<boolean> {
        if (!this.isLocalhost()) return false;

        try {
            const res = await fetch(API_ENDPOINTS.STATE, { cache: 'no-store' });
            if (!res.ok) return false;

            const diskState: WhatchadoinState = await res.json();
            if (!diskState || !diskState.updatedAt) return false;

            const currentState = this.getState();
            const localHasUnpushed = typeof localStorage !== 'undefined' &&
                localStorage.getItem(STORAGE_KEYS.HAS_UNPUSHED) === 'true';

            const diskTime = new Date(diskState.updatedAt).getTime();
            const localTime = new Date(currentState.updatedAt).getTime();

            // If disk has newer changes and local has no unpushed edits, hydrate local state
            if (diskTime > localTime && !localHasUnpushed) {
                console.log('[StorageManager] Hydrated newer state from local disk /api/state.');
                this.setState(diskState, false);
                return true;
            } else if (localHasUnpushed || localTime > diskTime) {
                // Local is newer: push to local disk
                this.queueLocalApiWrite(currentState);
            }
        } catch {
            return false;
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

    public getQuotes(): QuoteItem[] {
        return this.getState().quotes;
    }

    public updateQuotes(updater: QuoteItem[] | ((prev: QuoteItem[]) => QuoteItem[])): void {
        this.updateState(prev => ({
            ...prev,
            quotes: typeof updater === 'function' ? updater(prev.quotes) : updater
        }));
    }

    public getPlans(routineId?: string): { routinePlans: NoteItem[]; routineFolders: FolderItem[]; lifePlans: NoteItem[]; lifeFolders: FolderItem[] } {
        const state = this.getState();
        const rId = routineId || state.activeRoutineId;
        return {
            routinePlans: state.plans.byRoutine[rId] || [],
            routineFolders: state.plans.foldersByRoutine[rId] || [],
            lifePlans: state.plans.lifePlans,
            lifeFolders: state.plans.lifeFolders
        };
    }

    public updatePlans(routineId: string, notes: NoteItem[], folders?: FolderItem[]): void {
        this.updateState(prev => {
            const nextPlans = { ...prev.plans };
            nextPlans.byRoutine = { ...nextPlans.byRoutine, [routineId]: notes };
            if (folders) {
                nextPlans.foldersByRoutine = { ...nextPlans.foldersByRoutine, [routineId]: folders };
            }
            return { ...prev, plans: nextPlans };
        });
    }

    public updateLifePlans(notes: NoteItem[], folders?: FolderItem[]): void {
        this.updateState(prev => {
            const nextPlans = { ...prev.plans, lifePlans: notes };
            if (folders) {
                nextPlans.lifeFolders = folders;
            }
            return { ...prev, plans: nextPlans };
        });
    }

    public getSettings(): { currency: string; aiConfig: AIConfig } {
        return this.getState().settings;
    }

    public updateSettings(updates: Partial<{ currency: string; aiConfig: AIConfig }>): void {
        this.updateState(prev => ({
            ...prev,
            settings: {
                ...prev.settings,
                ...updates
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

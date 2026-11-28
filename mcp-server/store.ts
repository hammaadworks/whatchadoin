import fs from 'node:fs';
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

// Deterministically anchors to <project_root>/data/routine.json
export const PROJECT_ROOT = path.resolve(__dirname, '..');
export const DEFAULT_STATE_PATH = path.resolve(PROJECT_ROOT, 'data/routine.json');
export const STATE_FILE_PATH = process.env.WHATCHADOIN_STATE_PATH || DEFAULT_STATE_PATH;
export const SYNC_CONFIG_PATH = path.resolve(PROJECT_ROOT, '.sync_config.json');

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

export function normalizeDayName(dayStr: string): DayOfWeek | null {
    if (!dayStr) return null;
    const s = dayStr.trim().toLowerCase();
    for (const d of DAYS_OF_WEEK) {
        if (d.toLowerCase().startsWith(s.slice(0, 3))) {
            return d;
        }
    }
    return null;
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
    const isNested = parsed && typeof parsed.plans === 'object' && parsed.plans.byRoutine !== undefined;

    if (isNested) {
        return {
            version: parsed.version || 1,
            updatedAt: parsed.updatedAt || nowIso,
            revision: typeof parsed.revision === 'number' ? parsed.revision : 1,
            activeRoutineId: parsed.activeRoutineId || (parsed.routines?.[0]?.id ?? 'routine-1'),
            routines: Array.isArray(parsed.routines) ? parsed.routines : [],
            plans: {
                byRoutine: parsed.plans?.byRoutine || {},
                foldersByRoutine: parsed.plans?.foldersByRoutine || {},
                lifePlans: Array.isArray(parsed.plans?.lifePlans) ? parsed.plans.lifePlans : [],
                lifeFolders: Array.isArray(parsed.plans?.lifeFolders) ? parsed.plans.lifeFolders : []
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

class Store {
    private state: WhatchadoinState | null = null;
    private lastMtime: number = 0;
    private saveListeners = new Set<() => void>();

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
        return this.state!;
    }

    public checkReload(): void {
        try {
            if (fs.existsSync(STATE_FILE_PATH)) {
                const stat = fs.statSync(STATE_FILE_PATH);
                if (stat.mtimeMs > this.lastMtime) {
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
            // Fallback: If data/routine.json does not exist yet, check legacy ./routine.json
            if (!fs.existsSync(targetPath)) {
                const legacyPath = path.resolve(PROJECT_ROOT, 'routine.json');
                if (fs.existsSync(legacyPath)) {
                    targetPath = legacyPath;
                }
            }

            if (fs.existsSync(targetPath)) {
                const raw = fs.readFileSync(targetPath, 'utf-8');
                const parsed = JSON.parse(raw);
                this.state = normalizeLoadedState(parsed);
                const stat = fs.statSync(targetPath);
                this.lastMtime = stat.mtimeMs;
                return this.state;
            }
        } catch (e) {
            console.error('[Store] Failed to read state file:', e);
        }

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
        try {
            // Ensure parent directory exists
            const dir = path.dirname(STATE_FILE_PATH);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }

            this.state.updatedAt = new Date().toISOString();
            this.state.revision = (this.state.revision || 1) + 1;

            const dataStr = JSON.stringify(this.state, null, 2);
            // Write atomically to avoid partial file writes
            const tempPath = `${STATE_FILE_PATH}.tmp`;
            fs.writeFileSync(tempPath, dataStr, 'utf-8');
            fs.renameSync(tempPath, STATE_FILE_PATH);
            const stat = fs.statSync(STATE_FILE_PATH);
            this.lastMtime = stat.mtimeMs;

            // Notify save listeners (e.g. background Gist sync)
            this.saveListeners.forEach(fn => {
                try { fn(); } catch (err) { console.error('[Store] onSave error:', err); }
            });
        } catch (e) {
            console.error('[Store] Failed to save state file:', e);
            throw new Error(`Failed to persist whatchadoin state: ${(e as Error).message}`);
        }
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

    public getPlans(routineId?: string): NoteItem[] {
        const state = this.getState();
        const rId = routineId || state.activeRoutineId;
        return state.plans.byRoutine[rId] || [];
    }

    public setPlans(routineId: string, plans: NoteItem[]): void {
        const state = this.getState();
        if (!state.plans.byRoutine) state.plans.byRoutine = {};
        state.plans.byRoutine[routineId] = plans;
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

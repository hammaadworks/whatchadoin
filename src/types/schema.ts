import { ymdLocal } from '../utils/localDate';
import type { Routine, QuickTask, MediaType, HabitExperience } from './routine';
export type { Routine, QuickTask, MediaType, HabitExperience };
import type { CounterItem } from './counter';
export type { CounterItem };
import type { CoinsEntry } from './coins';
export type { CoinsEntry };
import type { LifeGoal, MoneyGoal } from './goals';
export type { LifeGoal, MoneyGoal };

export const SCHEMA_VERSION = 1;

export enum SyncMode {
    LOCAL_ONLY = 'local_only',
    CLOUD_GIST = 'cloud_gist'
}

export enum SyncStatus {
    UNCONFIGURED = 'unconfigured',
    IDLE = 'idle',
    PENDING = 'pending',
    SYNCING = 'syncing',
    ERROR = 'error'
}

export type SyncErrorType = 'auth' | 'scope' | 'notFound' | 'network' | 'parse' | 'unknown';

export interface SyncState {
    status: SyncStatus;
    lastSyncedAt: string | null;
    lastError: string | null;
    errorType?: SyncErrorType | null;
}

export const STORAGE_KEYS = {
    STATE: 'whatchadoin_state',
    SYNC_CONFIG: 'whatchadoin_sync_config',
    LAST_SYNCED_AT: 'whatchadoin_last_synced_at',
    LAST_MODIFIED_AT: 'whatchadoin_last_modified_at',
    LAST_SYNC_ERROR: 'whatchadoin_last_sync_error',
    HAS_UNPUSHED: 'whatchadoin_has_unpushed_changes',
    FORCE_SYNC_PUSH: 'whatchadoin_force_sync_push'
} as const;

export const SYNC_TIMINGS = {
    BATCH_INTERVAL_MS: 120_000,      // 2 minutes global batch interval
    LOCAL_API_DEBOUNCE_MS: 200       // Immediate disk write on localhost
} as const;

export const API_ENDPOINTS = {
    STATE: '/api/state'
} as const;

export interface NoteItem {
    id: string;
    title?: string;
    name?: string;
    content: string;
    folderId?: string | null;
    isLife?: boolean;
    createdAt?: number | string;
    updatedAt?: number | string;
    color?: string;
    pinned?: boolean;
}

export interface FolderItem {
    id: string;
    name: string;
    color?: string;
    isLife?: boolean;
    createdAt?: number | string;
}

export interface QuoteItem {
    id: string;
    text: string;
    author?: string;
    createdAt?: number;
}

export interface AIConfig {
    provider?: string;
    apiKey?: string;
    model?: string;
    customEndpoint?: string;
    [key: string]: unknown;
}

export interface MemosState {
    byRoutine: Record<string, NoteItem[]>;
    foldersByRoutine: Record<string, FolderItem[]>;
    lifePlans: NoteItem[];
    lifeFolders: FolderItem[];
}

export interface GoalsState {
    life: LifeGoal[];
    money: MoneyGoal[];
}

export interface TasksState {
    quick: QuickTask[];
}

export interface CoinsState {
    entries: CoinsEntry[];
    targets: Record<string, number>;
}

export interface SettingsState {
    currency: string;
    aiConfig: AIConfig;
}

/**
 * Universal Canonical State Schema
 * Shared 100% identically across:
 * 1. Browser localStorage ('whatchadoin_state')
 * 2. Local Disk (data/routine.json)
 * 3. GitHub Gist (whatchadoin_data.json)
 * 4. Export / Import Full Backups
 */
export interface WhatchadoinState {
    version: number;
    updatedAt: string;
    revision?: number;
    /** Random id written once when the file is first created; a revision is only comparable within one lineage. */
    lineage?: string;
    activeRoutineId: string;
    routines: Routine[];
    plans: MemosState;
    goals: GoalsState;
    tasks: TasksState;
    counters: CounterItem[];
    milestones: Record<string, string>;
    /** Daily Gist: milestone key (date#hash of the block text, utils/dailyGist milestoneKey) -> ISO time marked done. */
    milestonesDone?: Record<string, string>;
    coins: CoinsState;
    quotes: QuoteItem[];
    settings: SettingsState;
    contentDispatch: any | null;
}

export const createDefaultState = (): WhatchadoinState => ({
    version: SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    revision: 1,
    activeRoutineId: 'routine-1',
    routines: [{
        id: 'routine-1',
        name: 'Routine 1',
        desc: 'Default Routine',
        start: ymdLocal(new Date()),
        end: '',
        routineGoals: [],
        habits: [],
        templates: [{ id: 't1', name: 'Default Template', blocks: [] }],
        activeTemplateId: 't1',
        dayMapping: { Sunday: 't1', Monday: 't1', Tuesday: 't1', Wednesday: 't1', Thursday: 't1', Friday: 't1', Saturday: 't1' },
        timeLogs: {},
        dailyLogs: {},
        habitProgress: {},
        habitBundles: []
    }],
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
});

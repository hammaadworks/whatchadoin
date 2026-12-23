import type { LifeArea } from '../utils/lifeAreas.ts';
import type { Routine, QuickTask, MediaType, HabitExperience } from './routine';
export type { Routine, QuickTask, MediaType, HabitExperience };
import type { CounterItem } from './counter';
export type { CounterItem };
import type { CoinsEntry } from './coins';
export type { CoinsEntry };
import type { LifeGoal, MoneyGoal } from './goals';
import type { TimeEntry } from '../utils/timeLog.ts';
export type { LifeGoal, MoneyGoal };

export const SCHEMA_VERSION = 1;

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
    isPublic?: boolean;
}

export interface FolderItem {
    id: string;
    name: string;
    color?: string;
    isLife?: boolean;
    createdAt?: number | string;
    isPublic?: boolean;
}

/** A quote (D134, utils/quotes.ts): no `collectionId` = Unsorted; private unless `isPublic` (D108). */
export interface QuoteItem {
    id: string;
    text: string;
    author?: string;
    collectionId?: string;
    isPublic?: boolean;
    /** ISO time (older quotes: a number, or absent). */
    createdAt?: number | string;
}

/** A named bucket of quotes ("Life", "Motivation"); colour from the app's colour picker. */
export interface QuoteCollection {
    id: string;
    name: string;
    color?: string;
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
    /** After ticking a habit, offer "How long?" chips (absent = on). */
    askHowLong?: boolean;
    /** The user's areas of life (name + any colour); items with an `areaId` show its colour. See utils/lifeAreas. */
    lifeAreas?: LifeArea[];
    /** "Week starts on": 0 = Sunday (absent) ... 6 = Saturday; every weekly rule follows it (utils/localDate weekStartOf, D114). */
    weekStart?: number;
    /** whatchadoin_ai's goal rescan (D23-D32, utils/loadState sanitizeGoalRescan). */
    goalRescan?: GoalRescanState;
}

export interface GoalRescanState {
    /** ISO time of the last rescan; only notes changed after it are read (D24). */
    lastRescanAt?: string;
    /** Normalized names of goals the user deleted after a rescan added them: never re-added (D31; clearable in Settings → AI). */
    doNotReAdd: string[];
    /** Goals rescans added (id + name), so a later rescan can tell which of them the user deleted. */
    added: Array<{ id: string; name: string }>;
    /** A rescan cut short (page limit or a model error) goes on strictly after this note (mtime + path or memo id). */
    cursor?: { mtime: number; key: string };
}

/** The one running habit timer (▶/■); its start lives in state so it survives a reload. */
export interface RunningTimer { habitId: string; start: string; /** the routine it started in (absent on timers saved before 2026-12-07) */ routineId?: string }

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
    /** Public Mode switch of each milestone: date -> identities (utils/publicItems milestoneIdentity). */
    milestonesPublic: Record<string, string[]>;
    coins: CoinsState;
    quotes: QuoteItem[];
    quoteCollections: QuoteCollection[];
    settings: SettingsState;
    /** Time entries, shared across routines (utils/timeLog.ts); minutes are derived from start/end. */
    timeLogs: TimeEntry[];
    timer?: RunningTimer;
}

// The default state lives with the one loader (plain-node safe; this file's enums are not).
export { createDefaultState } from '../utils/loadState.ts';

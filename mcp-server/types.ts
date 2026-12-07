/**
 * Unified Canonical State Schema for MCP Server
 * Standardized byte-for-byte across:
 * 1. Browser localStorage ('whatchadoin_state')
 * 2. Local Disk (data/routine.json)
 * 3. GitHub Gist (whatchadoin_data.json)
 * 4. Full Backup files
 */

export const SCHEMA_VERSION = 1;

export type MediaType = 'video' | 'image' | 'link' | 'social';

export interface HabitExperience {
    note?: string;
    mediaUrl?: string;
    mediaType?: MediaType;
    rating?: number;
    recordedAt?: string;
}

export interface Habit {
    id: string;
    name: string;
    cadence?: 'daily' | 'weekly' | string;
    color?: string | null;
    routineGoalId?: string | null;
    routineGoalIds?: string[];
    lifeGoalIds?: string[];
    moneyGoalIds?: string[];
    notes?: string;
    duration?: number | string;
    targetDays?: number[];
    isPublic?: boolean;
    timelogs?: Record<string, boolean | number>;
    linkedGoals?: string[];
    templateId?: string;
    templateIds?: string[];
    carryOver?: boolean;
    tags?: string[];
    [key: string]: unknown;
}

export interface RoutineGoal {
    id: string;
    name: string;
    color?: string;
    cost?: number;
    isPublic?: boolean;
    notes?: string;
    targetDate?: string;
    [key: string]: unknown;
}

export interface HabitProgressEntry {
    current: number;
    target: number;
    unit?: 'minutes' | 'reps' | 'count' | string;
    updatedAt?: string;
}

export interface TemplateSubBlock {
    id: string;
    habitId: string;
    name: string;
    duration: number;
    color?: string;
    startTimeOffset: number;
    isPublic?: boolean;
}

export interface TemplateBlock {
    id: string;
    name: string;
    startTime: number;
    duration: number;
    color?: string;
    routineGoalId?: string;
    isPublic?: boolean;
    isBundle?: boolean;
    bundleId?: string;
    subBlocks?: TemplateSubBlock[];
}

export interface HabitBundleItem {
    id: string;
    habitId: string;
    name: string;
    duration: number;
    color?: string;
    isPublic?: boolean;
}

export interface HabitBundle {
    id: string;
    name: string;
    desc?: string;
    color?: string;
    items: HabitBundleItem[];
}

export interface Template {
    id: string;
    name: string;
    blocks: TemplateBlock[];
}

/**
 * Keyed by full weekday name ('Monday'..'Sunday'): that is what the app reads (HabitsPane, CalendarPane, MyDay, utils).
 * The MCP also accepts numeric keys (0=Sun..6=Sat) on input and rewrites them to names.
 */
export interface DayMapping {
    [dayName: string]: string;
}

export interface Routine {
    id: string;
    name: string;
    desc?: string;
    start?: string;
    end?: string;
    habits?: Habit[] | { daily?: Habit[]; weekly?: Habit[] };
    templates?: Template[];
    activeTemplateId?: string;
    dayMapping?: DayMapping;
    routineGoals?: RoutineGoal[];
    habitBundles?: HabitBundle[];
    dailyLogs?: Record<string, Record<string, boolean>>;
    habitExperiences?: Record<string, Record<string, HabitExperience>>;
    habitProgress?: Record<string, Record<string, HabitProgressEntry>>;
    timeLogs?: Record<string, any>;
    [key: string]: unknown;
}

// Goals and tasks use `name` (what the app reads and writes; see src/types/goals.ts and TasksPane).
// `text` is accepted only as an input alias by the MCP tools.
export interface LifeGoal {
    id: string;
    name: string;
    desc?: string;
    color?: string;
    cost?: number;
    isPublic?: boolean;
    createdAt?: string | number;
    completed?: boolean;
    type?: 'life' | string;
    [key: string]: unknown;
}

export interface MoneyGoal {
    id: string;
    name: string;
    desc?: string;
    color?: string;
    cost: number;
    isPublic?: boolean;
    createdAt?: string | number;
    completed?: boolean;
    type?: 'money' | string;
    [key: string]: unknown;
}

export interface QuickTask {
    id: string;
    name: string;
    completed: boolean;
    createdAt?: string | number;
    isPublic?: boolean;
    [key: string]: unknown;
}

// Mirrors src/types/counter.ts
export interface CounterEvent {
    id: string;
    timestamp: number;
    timeStr: string;
    amount: number;
    why?: string;
}

export interface TargetHistoryEntry {
    effectiveDate: string;
    targetCount: number;
}

export interface CounterItem {
    id: string;
    name: string;
    cadence: 'daily' | 'weekly' | 'total' | string;
    targetCount: number;
    targetHistory?: TargetHistoryEntry[];
    unit?: string;
    step?: number;
    quickSteps?: number[];
    color?: string;
    notes?: string;
    steps?: { name: string; target: number; step?: number; done?: number }[];
    stepOrder?: 'any';
    isNegative?: boolean;
    startDate?: string;
    createdAt?: number;
    backlog: number;
    todayCount: number;
    lastActiveDate: string;
    pastDaysCount?: number;
    pastTotalDid?: number;
    todayEvents?: CounterEvent[];
    [key: string]: unknown;
}

export interface CoinsEntry {
    id: string;
    year: number;
    month: number;
    amount: number;
    source: string;
    notes?: string;
    date?: string;
    createdAt?: number;
    [key: string]: unknown;
}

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
    [key: string]: unknown;
}

export interface FolderItem {
    id: string;
    name: string;
    color?: string;
    isLife?: boolean;
    createdAt?: number | string;
    [key: string]: unknown;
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

export interface WhatchadoinState {
    version: number;
    updatedAt: string;
    revision?: number;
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

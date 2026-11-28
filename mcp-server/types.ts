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
    color?: string;
    routineGoalId?: string;
    notes?: string;
    duration?: number | string;
    targetDays?: number[];
    isPublic?: boolean;
    timelogs?: Record<string, boolean | number>;
    linkedGoals?: string[];
    templateId?: string;
    templateIds?: string[];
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

export interface DayMapping {
    [dayOfWeek: number | string]: string;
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

export interface LifeGoal {
    id: string;
    text: string;
    isPublic?: boolean;
    createdAt?: number;
    completed?: boolean;
    category?: string;
    [key: string]: unknown;
}

export interface MoneyGoal {
    id: string;
    text: string;
    cost: number;
    isPublic?: boolean;
    createdAt?: number;
    completed?: boolean;
    [key: string]: unknown;
}

export interface QuickTask {
    id: string;
    text: string;
    completed: boolean;
    createdAt?: number;
    isPublic?: boolean;
    [key: string]: unknown;
}

export interface CounterEvent {
    id?: string;
    timestamp: number;
    delta: number;
    note?: string;
    date?: string;
}

export interface CounterItem {
    id: string;
    name: string;
    targetCount: number;
    unit?: string;
    todayCount: number;
    color?: string;
    icon?: string;
    cadence?: string;
    targetHistory?: any[];
    events?: CounterEvent[];
    logs?: Record<string, number>;
    [key: string]: unknown;
}

export interface CoinsEntry {
    id: string;
    year?: number;
    month?: number;
    date?: string;
    amount: number;
    source: string;
    notes?: string;
    desc?: string;
    category?: string;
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

export interface PlansState {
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
    activeRoutineId: string;
    routines: Routine[];
    plans: PlansState;
    goals: GoalsState;
    tasks: TasksState;
    counters: CounterItem[];
    milestones: Record<string, string>;
    coins: CoinsState;
    quotes: QuoteItem[];
    settings: SettingsState;
    contentDispatch: any | null;
}

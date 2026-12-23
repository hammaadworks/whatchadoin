export interface TemplateSubBlock {
    id: string;
    habitId: string;
    name: string;
    duration: number;
    color?: string;
    startTimeOffset: number; // minutes from container start (e.g. 0, 5, 10)
    isPublic?: boolean;
}

export interface TemplateBlock {
    id: string;
    name: string;
    startTime: number; // minutes from midnight (0-1439)
    duration: number; // in minutes
    color?: string;
    /** the habit this block schedules; name, colour and Public switch come from it (stored slim, filled on load) */
    habitId?: string;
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

export interface Habit {
    id: string;
    name: string;
    cadence?: 'daily' | 'weekly' | string;
    color?: string;
    /** Life area (utils/lifeAreas): when set, the colour comes from the area. */
    areaId?: string;
    routineGoalId?: string | null;
    routineGoalIds?: string[];
    lifeGoalIds?: string[];
    moneyGoalIds?: string[];
    notes?: string;
    duration?: number | string;
    /** Planned length as text ('30m', '1h'); `duration` is the same in minutes. */
    time?: string;
    desc?: string;
    targetDays?: number[];
    isPublic?: boolean;
    timelogs?: Record<string, boolean | number>;
    linkedGoals?: string[];
    templateId?: string;
    templateIds?: string[];
    /** Data uses `type`; `cadence` is the older name. */
    type?: 'daily' | 'weekly' | string;
    /** D49: a missed day carries over to the Daily Gist until done. False for time-bound habits (default true). */
    carryOver?: boolean;
    /** D96: ask "How long?" after a tick and count its minutes toward the plan (D97). Off unless he turns it on (D100). */
    trackTime?: boolean;
    /** D106: with Track time, the habit ticks itself once the day's minutes reach its planned length. Off = minutes are only logged; only he ticks it (push-ups: the count is the goal, not the time). */
    autoDone?: boolean;
    /** D74: first day this habit counts (YYYY-MM-DD), set when it is created; days before it are never "missed". Absent = the routine's start. */
    startDate?: string;
    /** D59: lowercase labels (e.g. "asr") for search; see utils/habitTags.ts. */
    tags?: string[];
    [key: string]: unknown;
}

export interface RoutineGoal {
    id: string;
    name: string;
    color?: string;
    areaId?: string;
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

export type MediaType = 'video' | 'image' | 'link' | 'social';

export interface HabitExperience {
    note?: string;
    mediaUrl?: string;
    mediaType?: MediaType;
    rating?: number; // 1-5 reflection rating
    recordedAt?: string; // ISO 8601 string
}

/** Full weekday name ('Sunday' … 'Saturday') → templateId. The app, MCP and data file all use names. */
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
    /** Old per-routine time logs; read once into `state.timeLogs` (utils/loadState) and then removed. */
    timeLogs?: Record<string, any>;
    /** Daily Gist: counters pinned to the gist; empty or absent = the daily counters. */
    gistCounterIds?: string[];
    /** Daily Gist: the habit that saving the journal ticks (e.g. 'td-night-journal'); absent = none. */
    journalHabitId?: string;
    /** date -> habitId -> ISO time it was marked done late (the habit is also true in dailyLogs). */
    lateDone?: Record<string, Record<string, string>>;
    /**
     * date -> habitId -> ISO time it was ticked (D150): every tick through the one tick rule stamps it, an untick
     * removes it, a repeated tick keeps the first time. A habit planned in several blocks also stamps each block's
     * `instance_*` key, as dailyLogs does. Files from before 2026-12-24 have none.
     */
    doneAt?: Record<string, Record<string, string>>;
    /** date -> habitId -> the description's "- [ ]" steps ticked that day, by their text (older entries: index); resets daily. */
    descChecks?: Record<string, Record<string, Array<string | number>>>;
    /** Archived on this local date (YYYY-MM-DD): hidden from the picker, data kept; absent = active. Never the active routine. */
    archivedAt?: string;
    [key: string]: unknown;
}



export interface QuickTask {
    id: string;
    name: string;
    completed: boolean;
    createdAt?: string; // ISO
    completedAt?: string; // ISO
    isPublic?: boolean;
    [key: string]: unknown;
}

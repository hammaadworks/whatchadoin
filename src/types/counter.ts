export type CounterCadence = 'daily' | 'weekly' | 'total';

export interface TargetHistoryEntry {
    effectiveDate: string; // 'YYYY-MM-DD'
    targetCount: number;
}

export interface CounterEvent {
    id: string;
    timestamp: number;        // epoch milliseconds
    timeStr: string;          // e.g. "14:32"
    amount: number;           // e.g. +1, +5, -1
    why?: string;             // optional note/reason (e.g. "bored after lunch")
}

export interface CounterStep {
    name: string;             // e.g. "Alhamdulillah", "Pushups"
    target: number;           // count for this item in a period, e.g. 100
    step?: number;            // tap size for this item (any-order umbrellas), e.g. 4
    done?: number;            // count this period (any-order umbrellas only; in-order steps derive it from todayCount)
    owed?: number;            // carried over from past periods for this item (his ask 2026-12-10); shown apart from today's target
}

export interface CounterItem {
    id: string;
    name: string;             // e.g. "Pushups", "SubhanAllah", "Instagram Doomscroll"
    cadence: CounterCadence;  // 'daily' | 'weekly'
    targetCount: number;      // initial or default target
    targetHistory?: TargetHistoryEntry[]; // target changes with effective dates
    unit?: string;            // e.g. "reps", "zikr", "times", "glasses"
    step?: number;            // default step for quick tap e.g. 1
    quickSteps?: number[];    // e.g. [1, 5, 10, 33]
    color?: string;           // accent hex code
    notes?: string;           // purpose / rules
    steps?: CounterStep[];    // optional items under this counter (an umbrella); target = sum of item targets
    stepOrder?: 'any';        // 'any' = each item counted on its own (Workout); absent = done in order, taps fill one item then the next (Face Zikr)
    isNegative?: boolean;     // true if tracking a vice/distraction
    startDate?: string;       // YYYY-MM-DD tracking start date
    isPublic?: boolean;       // shows in Public Mode (private by default, like every item)
    routineIds?: string[];    // routine counter: shows and adds its target only in these routines; absent/empty = life counter
    templateIds?: string[];   // routine counter limited to these templates (of its routines); absent = every day of the routine
    createdAt: number;

    // Lightweight cumulative tracking (no unbounded daily logs needed)
    backlog: number;          // Running cumulative backlog accumulated prior to current active period
    todayCount: number;       // Count completed in current active period
    lastActiveDate: string;   // 'YYYY-MM-DD' representing active period (day for daily, Sunday for weekly)
    pastDaysCount?: number;   // Number of closed days/periods
    pastTotalDid?: number;    // Cumulative units done across closed periods
    todayEvents?: CounterEvent[]; // Audit trail for current active period
}


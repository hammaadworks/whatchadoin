export type CounterCadence = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'total'; // total = never starts fresh
/** How entries add up (his ask 2026-12-13): total = they add up; best = the highest single entry; latest = the last one. */
export type CounterMeasure = 'total' | 'best' | 'latest';

/** One closed period's result: the bar a "beat my last one" counter must beat next. */
export interface PeriodValue {
    start: string;            // 'YYYY-MM-DD', the period's first day
    value: number;
    entries?: number[];       // best/latest: that period's entries, so a later untick of a past day can take one off (max 50)
}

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
    unit?: string;            // this item's own unit, e.g. 'sec' for Dead hang in a 'reps' counter; absent = the counter's
    link?: string;            // a demo for this item (http/https only), e.g. an exercise animation (my ask 2026-12-18)
    done?: number;            // count this period (any-order umbrellas only; in-order steps derive it from todayCount)
    owed?: number;            // carried over from past periods for this item (his ask 2026-12-10); shown apart from today's target
    entries?: number[];       // best/latest counters: this period's entries for this item (e.g. sets of 8, 10)
    history?: PeriodValue[];  // best/latest or beat counters: this item's closed periods, newest last (max 104)
}

export interface CounterItem {
    id: string;
    name: string;             // e.g. "Pushups", "SubhanAllah", "Instagram Doomscroll"
    cadence: CounterCadence;  // the period it starts fresh every
    targetCount: number;      // initial or default target
    targetHistory?: TargetHistoryEntry[]; // target changes with effective dates
    unit?: string;            // e.g. "reps", "zikr", "times", "glasses"
    step?: number;            // default step for quick tap e.g. 1
    quickSteps?: number[];    // e.g. [1, 5, 10, 33]
    color?: string;           // accent hex code
    notes?: string;           // purpose / rules
    steps?: CounterStep[];    // optional items under this counter (an umbrella); target = sum of item targets
    stepOrder?: 'any';        // 'any' = each item counted on its own (Workout); absent = done in order, taps fill one item then the next (Face Zikr)
    isNegative?: boolean;     // true if tracking a vice/distraction (a limit to stay under)
    beatLast?: true;          // "Beat my last one": no fixed target, this period must beat the last one (never with isNegative)
    measure?: CounterMeasure; // absent = 'total'
    entries?: number[];       // best/latest counters without items: this period's entries
    periodHistory?: PeriodValue[]; // best/latest or beat counters: closed periods, newest last (max 104)
    startDate?: string;       // YYYY-MM-DD tracking start date
    isPublic?: boolean;       // shows in Public Mode (private by default, like every item)
    routineIds?: string[];    // routine counter: shows and adds its target only in these routines; absent/empty = life counter
    templateIds?: string[];   // routine counter limited to these templates (of its routines); absent = every day of the routine
    createdAt: number;

    // Lightweight cumulative tracking (no unbounded daily logs needed)
    backlog: number;          // Running cumulative backlog accumulated prior to current active period
    entryAt?: number;         // best/latest: epoch ms of the last entry logged this period; a sync merge keeps the later weigh-in (D120)
    todayCount: number;       // Count completed in current active period (best/latest: the period's value)
    lastActiveDate: string;   // 'YYYY-MM-DD' representing active period (day for daily, Sunday for weekly)
    pastDaysCount?: number;   // Number of closed days/periods
    pastTotalDid?: number;    // Cumulative units done across closed periods
    todayEvents?: CounterEvent[]; // Audit trail for current active period
}


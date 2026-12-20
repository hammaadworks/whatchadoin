import type {CounterCadence, CounterItem, CounterMeasure} from '../../types/counter';
import type {WinRule} from '../../utils/counterStore';

export const PERIOD_NOUN: Record<CounterCadence, string> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year', total: '' };
export const CADENCE_LABEL: Partial<Record<CounterCadence, string>> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' };
export const PERIOD_WORD: Partial<Record<CounterCadence, string>> = { daily: ' today', weekly: ' this week', monthly: ' this month', yearly: ' this year' };

/** The Add / Edit Counter form. */
export interface CounterFormState {
    name: string;
    cadence: CounterCadence;
    targetCount: number;
    currentCount: number;
    unit: string;
    step: number;
    quickSteps: string;
    color: string;
    notes: string;
    steps: string;
    stepOrder: 'order' | 'any';
    /** what counts as winning: reach a target, stay under a limit, beat my last one */
    aim: WinRule;
    /** how entries count: add up, keep my best, keep my latest */
    measure: CounterMeasure;
    backlog: number;
    isPublic: boolean;
    /** D107: [] = life counter */
    routineIds: string[];
    /** the active routine's chosen templates; [] = every day */
    templateIds: string[];
    /** "Starts on" (YYYY-MM-DD): days before it add no target; '' = every day */
    startDate: string;
}

/** Changing a target, with the scope prompt. */
export interface TargetChange {
    counter: CounterItem;
    prevTarget: number;
    newTarget: number;
    scope: 'from_today' | 'all';
}

/** Directly editing/adjusting the carried-over backlog. */
export interface BacklogEdit {
    counter: CounterItem;
    currentBacklog: number;
    newBacklog: number;
}

/** Log with Reason ("When & Why"). */
export interface ReasonEntry {
    counter: CounterItem;
    amount: number;
    why: string;
}

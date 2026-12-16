/**
 * Life and routine counters (his design 2026-12-09, D107). Counters follow the same rules as habits and memos:
 * - Life counter (no routineIds): shows every day and adds its target every day.
 * - Routine counter: shows only while one of its routines is the active one (like routine memos, habits, goals) and
 *   adds its target only on its active days: inside a routine's start..end dates (as habit carry-over counts days),
 *   on that routine's chosen templates (templateIds; none chosen = every day). On another template it sits in the
 *   "Other templates" fold (D88), and a count there is an extra.
 * Pure: shared by the app, the in-app assistant and the MCP.
 */
import type { CounterItem } from '../types/counter';
import type { Routine } from '../types/routine';
import { periodEnd, periodIsActive, periodStart, rolloverCounterIfNeeded } from './counterModel.ts';
import { templateFor } from './templateDay.ts';

type Scoped = Pick<CounterItem, 'routineIds' | 'templateIds' | 'startDate'>;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const hasStart = (c: Pick<CounterItem, 'startDate'>) => typeof c.startDate === 'string' && YMD.test(c.startDate);

/** "Starts on" (his ask 2026-12-15): days before the counter's startDate add no target, life or routine. */
export const counterStartsBy = (c: Pick<CounterItem, 'startDate'>, date: string) => !hasStart(c) || date >= c.startDate!;
/** The start day when it is still ahead of `today`, else null (a never-reset counter has no start day). */
export const counterStartsLater = (c: Pick<CounterItem, 'startDate' | 'cadence'>, today: string): string | null =>
    c.cadence === 'total' || counterStartsBy(c, today) ? null : c.startDate!;

export const counterRoutineIds = (c: Scoped): string[] => (Array.isArray(c.routineIds) ? c.routineIds.filter(Boolean) : []);
export const isLifeCounter = (c: Scoped) => counterRoutineIds(c).length === 0;

/** Shows while this routine is active: life counters always, routine counters only in their own routines. */
export const counterInRoutine = (c: Scoped, routineId: string | null | undefined) =>
    isLifeCounter(c) || (!!routineId && counterRoutineIds(c).includes(routineId));

/** The routine's templates the counter is limited to, or null = every template (none chosen, or none of this routine's). */
function chosenTemplates(c: Scoped, routine: Routine): string[] | null {
    const own = new Set((routine.templates || []).map(t => t.id));
    const ids = (c.templateIds || []).filter(id => own.has(id));
    return ids.length ? ids : null;
}

/** Is the counter planned for this template? (Life counters and counters without chosen templates: every template.) */
export function counterOnTemplate(c: Scoped, routine: Routine, templateId: string | null | undefined): boolean {
    if (!templateId || isLifeCounter(c)) return true;
    const ids = chosenTemplates(c, routine);
    return !ids || ids.includes(templateId);
}

/** Inside the routine's start..end, and before the day it was archived (an archived routine never adds targets). */
const inDates = (r: Routine, date: string) =>
    (!(typeof r.start === 'string' && YMD.test(r.start)) || date >= r.start) && (!(typeof r.end === 'string' && YMD.test(r.end)) || date <= r.end)
    && (!(typeof r.archivedAt === 'string' && YMD.test(r.archivedAt)) || date < r.archivedAt);

/** Does the counter add its target on this day? From its start day on: life always; routine inside a routine's dates, on its chosen templates. */
export function counterActiveOn(c: Scoped, routines: Routine[], date: string): boolean {
    if (!counterStartsBy(c, date)) return false;
    if (isLifeCounter(c)) return true;
    const ids = counterRoutineIds(c);
    return routines.some(r => ids.includes(r.id) && inDates(r, date) && counterOnTemplate(c, r, templateFor(r, date)?.id));
}

/** The day test for the rollover; undefined for a life counter without a start day (every day counts). */
export const counterActiveDays = (c: CounterItem, routines: Routine[]): ((date: string) => boolean) | undefined =>
    isLifeCounter(c) && !hasStart(c) ? undefined : (date: string) => counterActiveOn(c, routines, date);

/** Does the period holding `date` carry a target? Daily: that day. Week, month, year: any active day in it. Total: always. */
export function counterPeriodActive(c: CounterItem, routines: Routine[], date: string): boolean {
    if (c.cadence === 'total') return true;
    if (isLifeCounter(c)) {
        // a life counter: the whole period is on once it starts, off before; only a period holding the start day is scanned
        if (!hasStart(c) || periodStart(c.cadence, date) >= c.startDate!) return true;
        if (periodEnd(c.cadence, date) < c.startDate!) return false;
    }
    return periodIsActive(c.cadence, periodStart(c.cadence, date), d => counterActiveOn(c, routines, d));
}

/** Rolls the counter over to `today`, adding targets only for its active days. The one entry point for rollover. */
export const rolloverScoped = (c: CounterItem, today: string, routines: Routine[]) =>
    rolloverCounterIfNeeded(c, today, counterActiveDays(c, routines));

/** Shows in this routine on this day's template (today's list); false = hidden (other routine) or in the fold. */
export const counterShowsOn = (c: CounterItem, routine: Routine, date: string) =>
    counterInRoutine(c, routine.id) && counterOnTemplate(c, routine, templateFor(routine, date)?.id);

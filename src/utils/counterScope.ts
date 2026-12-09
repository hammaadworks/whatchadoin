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
import { rolloverCounterIfNeeded } from './counterModel.ts';
import { addDays, sundayOf } from './localDate.ts';
import { templateFor } from './templateDay.ts';

type Scoped = Pick<CounterItem, 'routineIds' | 'templateIds'>;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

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

/** Does the counter add its target on this day? Life: always. Routine: inside a routine's dates, on its chosen templates. */
export function counterActiveOn(c: Scoped, routines: Routine[], date: string): boolean {
    if (isLifeCounter(c)) return true;
    const ids = counterRoutineIds(c);
    return routines.some(r => ids.includes(r.id) && inDates(r, date) && counterOnTemplate(c, r, templateFor(r, date)?.id));
}

/** The day test for the rollover; undefined for a life counter (every day counts). */
export const counterActiveDays = (c: CounterItem, routines: Routine[]): ((date: string) => boolean) | undefined =>
    isLifeCounter(c) ? undefined : (date: string) => counterActiveOn(c, routines, date);

/** Does the period holding `date` carry a target? Daily: that day. Weekly: any active day in its week. Total: always. */
export function counterPeriodActive(c: CounterItem, routines: Routine[], date: string): boolean {
    if (isLifeCounter(c) || c.cadence === 'total') return true;
    if (c.cadence !== 'weekly') return counterActiveOn(c, routines, date);
    const sun = sundayOf(date);
    return [0, 1, 2, 3, 4, 5, 6].some(i => counterActiveOn(c, routines, addDays(sun, i)));
}

/** Rolls the counter over to `today`, adding targets only for its active days. The one entry point for rollover. */
export const rolloverScoped = (c: CounterItem, today: string, routines: Routine[]) =>
    rolloverCounterIfNeeded(c, today, counterActiveDays(c, routines));

/** Shows in this routine on this day's template (today's list); false = hidden (other routine) or in the fold. */
export const counterShowsOn = (c: CounterItem, routine: Routine, date: string) =>
    counterInRoutine(c, routine.id) && counterOnTemplate(c, routine, templateFor(routine, date)?.id);

/**
 * Pure counter maths, shared by the app (counterStore) and the MCP server (2026-12-07 audit: the MCP had a hand-ported
 * copy that rolled a counter with no cadence over daily while the app did it weekly). No storage, no browser APIs.
 */
import type { CounterCadence, CounterItem, CounterMeasure, CounterStep, PeriodValue } from '../types/counter';
import { carryStepsOver, clearStepsIfReset, counterStepProgress, parseCounterSteps, rebaseSteps } from './counterSteps.ts';
import { addDays, weekStartOf } from './localDate.ts';

/*
 * Every counter answers three plain questions (his ask 2026-12-13), so new uses need no new code:
 * 1. How entries add up (`measure`): total = they add up (default); best = the highest single entry of the period
 *    (most push-ups in one set); latest = the last entry (a weigh-in). Recording +v logs an entry of v, -v takes one
 *    entry of v off (an untick undoes its tick). `todayCount` is always the period's value, so every reader works.
 * 2. When it starts fresh (`cadence`): day, week (from the "Week starts on" day), calendar month, calendar year, or never ('total').
 * 3. What counts as winning (`winRule`): reach a target, stay under a limit (`isNegative`), or beat the last closed
 *    period (`beatLast`: no fixed target, no carry-over; strictly more than the bar, which is the last period's value).
 */

export const COUNTER_CADENCES: CounterCadence[] = ['daily', 'weekly', 'monthly', 'yearly', 'total'];
export type WinRule = 'reach' | 'under' | 'beat';
export const winRule = (c: Pick<CounterItem, 'beatLast' | 'isNegative'>): WinRule => (c.beatLast ? 'beat' : c.isNegative ? 'under' : 'reach');
export const measureOf = (c: Pick<CounterItem, 'measure'>): CounterMeasure => (c.measure === 'best' || c.measure === 'latest' ? c.measure : 'total');
/** Past shortfalls carry over (backlog, items' owed) only where entries add up toward a fixed target. */
export const carriesOver = (c: Pick<CounterItem, 'beatLast' | 'isNegative' | 'measure'>) => winRule(c) !== 'beat' && measureOf(c) === 'total';
/** Counters that keep their closed periods (the bar to beat, a best or latest per period). */
export const keepsHistory = (c: Pick<CounterItem, 'beatLast' | 'isNegative' | 'measure'>) => winRule(c) === 'beat' || measureOf(c) !== 'total';

const round = (n: number) => Math.round(n * 10000) / 10000;
const HISTORY_MAX = 104; // two years of weeks
const ENTRIES_MAX = 500; // a never-resetting best/latest counter keeps only its recent entries
const PAST_ENTRIES_MAX = 50; // a closed period keeps its last 50 entries (its value is stored apart, so it stays exact)

/**
 * First day of the period holding `date`: the day, its week's start day (the "Week starts on" setting, Sunday by
 * default), the 1st of its month, 1 January.
 * When the start day changes (D114), both sides of a rollover are measured by the new rule: the current week's count
 * is kept and runs until the next start day, so nothing is lost and no week closes (or adds its target) twice.
 */
export function periodStart(cadence: CounterCadence | undefined, date: string): string {
    if (cadence === 'weekly') return weekStartOf(date);
    if (cadence === 'monthly') return `${date.slice(0, 7)}-01`;
    if (cadence === 'yearly') return `${date.slice(0, 4)}-01-01`;
    return date; // daily, and the default when cadence is missing
}

/** First day of the next period after the one starting at `start`. */
export function nextPeriodStart(cadence: CounterCadence | undefined, start: string): string {
    if (cadence === 'weekly') return addDays(start, 7);
    if (cadence === 'monthly') {
        const [y = 2026, m = 1] = start.split('-').map(Number);
        return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
    }
    if (cadence === 'yearly') return `${Number(start.slice(0, 4)) + 1}-01-01`;
    return addDays(start, 1);
}

/** Last day of the period holding `date`. */
export const periodEnd = (cadence: CounterCadence | undefined, date: string) => addDays(nextPeriodStart(cadence, periodStart(cadence, date)), -1);

/** Does the period starting at `start` add a target? Daily: that day; longer periods: any of their days. */
export function periodIsActive(cadence: CounterCadence | undefined, start: string, isActive: (date: string) => boolean): boolean {
    const end = nextPeriodStart(cadence, start);
    for (let d = start; d < end; d = addDays(d, 1)) if (isActive(d)) return true;
    return false;
}

/** The value of a period's entries: their sum, the highest, or the last (0 with none). */
export function measureValue(measure: CounterMeasure, entries: number[] | undefined): number {
    const list = entries || [];
    if (!list.length) return 0;
    if (measure === 'best') return Math.max(...list);
    if (measure === 'latest') return list[list.length - 1]!;
    return round(list.reduce((a, b) => a + b, 0));
}

/** Logs an entry of `v` (v > 0) or takes one entry of size -v off (the latest such); `changed` is false when none matched. */
export function withEntry(entries: number[] | undefined, v: number): { entries: number[]; changed: boolean } {
    const list = [...(entries || [])];
    const amount = round(v);
    if (amount > 0) return { entries: [...list, amount].slice(-ENTRIES_MAX), changed: true };
    const i = list.lastIndexOf(-amount);
    if (i === -1) return { entries: list, changed: false };
    list.splice(i, 1);
    return { entries: list, changed: true };
}

/** The record (PR): the closed period with the highest value; on a tie the first one to reach it. Null before any closes. */
export const recordOf = (history: PeriodValue[] | undefined): PeriodValue | null =>
    history?.length ? history.reduce((best, h) => (h.value > best.value ? h : best)) : null;

/**
 * Adds (or replaces) one closed period, oldest first, keeping the last 104 and always the record period (his ask
 * 2026-12-15: the best ever must never be trimmed away), so the PR stays exact however old it is. Limit: once periods
 * are trimmed, a later untick that lowers the kept record week can only fall back to the best week still kept.
 */
export function pushHistory(history: PeriodValue[] | undefined, entry: PeriodValue): PeriodValue[] {
    const all = [...(history || []).filter(h => h.start !== entry.start), entry].sort((a, b) => a.start.localeCompare(b.start));
    if (all.length <= HISTORY_MAX) return all;
    const record = recordOf(all)!;
    const recent = all.slice(-HISTORY_MAX);
    return recent.includes(record) ? recent : [record, ...all.slice(-(HISTORY_MAX - 1))];
}

/** The bar to beat: the most recent closed period's value, or null before the first one closes. */
export const barOf = (history: PeriodValue[] | undefined): number | null => (history?.length ? history[history.length - 1]!.value : null);

/** Growth over the bar in percent (one decimal); null when there is no bar or it is 0. */
export const growthPercent = (value: number, bar: number | null): number | null =>
    bar ? Math.round(((value - bar) / bar) * 1000) / 10 : null;

/** Each item's value this period: its count (entries add up) or its best/latest entry. */
export function itemValues(c: Pick<CounterItem, 'steps' | 'stepOrder' | 'todayCount' | 'measure'>): number[] {
    const m = measureOf(c);
    if (m === 'total') return counterStepProgress(c, c.todayCount || 0)?.perStep ?? [];
    return parseCounterSteps(c.steps).map(s => measureValue(m, s.entries));
}

export interface BeatItem { name: string; value: number; bar: number | null; beaten: boolean; record: number | null; newRecord: boolean }
export interface BeatStatus {
    value: number;          // this period
    bar: number | null;     // the last closed period (null: first period, setting the bar)
    growth: number | null;  // percent over the bar
    met: boolean;           // strictly beat it (with items: every item that has a bar beat its own)
    first: boolean;         // no bar anywhere yet: no nag
    record: number | null;  // the PR: best closed period ever (null: none closed yet)
    newRecord: boolean;     // this period is above the PR (a new PR once it closes)
    items?: BeatItem[];
}

/** Where a "beat my last one" counter stands this period. `c` is rolled over to the day asked about. */
export function beatStatus(c: CounterItem): BeatStatus {
    const value = c.todayCount || 0;
    const bar = barOf(c.periodHistory);
    const pr = recordOf(c.periodHistory)?.value ?? null;
    const record = { record: pr, newRecord: pr !== null && value > pr };
    const list = parseCounterSteps(c.steps);
    if (!list.length) return { value, bar, growth: growthPercent(value, bar), met: bar !== null && value > bar, first: bar === null, ...record };
    const values = itemValues(c);
    const items = list.map((s, i) => {
        const itemBar = barOf(s.history);
        const itemPr = recordOf(s.history)?.value ?? null;
        const v = values[i] || 0;
        return { name: s.name, value: v, bar: itemBar, beaten: itemBar !== null && v > itemBar, record: itemPr, newRecord: itemPr !== null && v > itemPr };
    });
    const withBar = items.filter(x => x.bar !== null);
    // items with no bar yet do not block; with no bars at all it is the first period
    return { value, bar, growth: growthPercent(value, bar), met: withBar.length > 0 && withBar.every(x => x.beaten), first: withBar.length === 0, ...record, items };
}

/**
 * The counter with entries counted another way. Switching keeps the period: a count becomes one entry, an entry list
 * its value. Closed periods were measured the old way (a best set is not a week's total), so the history goes and the
 * next closed period sets a fresh bar and PR.
 */
export function withMeasure(c: CounterItem, measure: CounterMeasure): CounterItem {
    if (measureOf(c) === measure) return c;
    const out = switchMeasure(c, measure);
    delete out.periodHistory;
    if (out.steps) out.steps = out.steps.map(({ history: _h, ...s }) => s);
    return out;
}

function switchMeasure(c: CounterItem, measure: CounterMeasure): CounterItem {
    const was = measureOf(c);
    const out: CounterItem = { ...c };
    if (measure === 'total') {
        delete out.measure;
        delete out.entries;
        if (out.steps) out.steps = out.steps.map(({ entries: _e, ...s }) => s);
        return out;
    }
    out.measure = measure;
    if (out.steps?.length) {
        // items keep their own entries, so they are counted one by one (any order)
        if (out.stepOrder !== 'any') { const r = rebaseSteps(out, out.steps, 'any'); out.steps = r.steps; out.stepOrder = 'any'; }
        out.steps = out.steps.map(({ entries, done, ...s }): CounterStep => {
            const keep = was === 'total' ? (done ? [done] : []) : entries || [];
            return keep.length ? { ...s, entries: keep, done: measureValue(measure, keep) } : s;
        });
        out.todayCount = round(out.steps.reduce((a, s) => a + (s.done || 0), 0));
        return out;
    }
    const keep = was === 'total' ? (c.todayCount ? [c.todayCount] : []) : c.entries || [];
    if (keep.length) out.entries = keep; else delete out.entries;
    out.todayCount = measureValue(measure, keep);
    return out;
}

/** The counter with a new aim. Beat and limit are exclusive; switching to Beat keeps the stored backlog (lossless) but it is never used. */
export function withWinRule(c: CounterItem, rule: WinRule): CounterItem {
    const out: CounterItem = { ...c };
    delete out.beatLast;
    if (rule === 'beat') { out.beatLast = true; delete out.isNegative; }
    else if (rule === 'under') out.isNegative = true;
    else if (out.isNegative) out.isNegative = false;
    return out;
}

/**
 * Logs `v` on a best/latest counter: an entry of v, or -v takes one entry of v off. Items: on `itemIndex`, else a plus
 * goes to the first item with nothing logged this period and a minus to the last item holding that entry.
 * Returns the changed fields (todayCount = the period's value; with items, the sum of the items' values).
 */
export function applyEntry(c: CounterItem, v: number, itemIndex?: number): { patch: Partial<CounterItem>; changed: boolean; itemName?: string } {
    const m = measureOf(c);
    const list = parseCounterSteps(c.steps);
    if (!list.length) {
        const r = withEntry(c.entries, v);
        return { patch: { entries: r.entries.length ? r.entries : undefined, todayCount: measureValue(m, r.entries) }, changed: r.changed };
    }
    let i = itemIndex ?? -1;
    if (i < 0 || i >= list.length) {
        if (v > 0) i = Math.max(0, list.findIndex(s => !s.entries?.length));
        else for (let k = list.length - 1; k >= 0; k--) if (list[k]!.entries?.includes(round(-v))) { i = k; break; }
    }
    if (i === -1) return { patch: {}, changed: false };
    const r = withEntry(list[i]!.entries, v);
    const { entries: _e, done: _d, ...rest } = list[i]!;
    list[i] = r.entries.length ? { ...rest, entries: r.entries, done: measureValue(m, r.entries) } : rest;
    return { patch: { steps: list, todayCount: round(list.reduce((a, s) => a + (s.done || 0), 0)) }, changed: r.changed, itemName: list[i]!.name };
}

/**
 * A tick or untick for a closed period of a counter that keeps history (no backlog to move). Entries that add up change
 * that period's value by v. A best/latest period keeps its entries (D114), so a past tick logs v there and its untick
 * takes that entry off, and the period's value (the bar) is recomputed exactly; a period left with no entry is dropped,
 * as an empty best/latest period is never recorded. A period saved before entries were kept: a tick raises a best or
 * sets a latest, an untick leaves it (no guess). The current or a future period is never written.
 * The period is found by the date it covers, so weeks saved under an older "Week starts on" day still match.
 */
export function withPastEntry(c: CounterItem, v: number, date: string, itemIndex?: number): CounterItem {
    const start = periodStart(c.cadence, date);
    if (c.cadence === 'total' || !c.lastActiveDate || start >= periodStart(c.cadence, c.lastActiveDate)) return c;
    // a period that ended before the start day (D115) is never recorded, so a late tick there sets no bar and no PR
    if (typeof c.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.startDate) && periodEnd(c.cadence, date) < c.startDate) return c;
    const m = measureOf(c);
    const adjust = (history: PeriodValue[] | undefined): PeriodValue[] | undefined => {
        const old = history?.find(h => h.start <= date && date < nextPeriodStart(c.cadence, h.start));
        const at = old?.start ?? start;
        if (m === 'total') return old || v > 0 ? pushHistory(history, { start: at, value: Math.max(0, round((old?.value || 0) + v)) }) : history;
        if (old && !old.entries) {
            if (v <= 0) return history;
            return pushHistory(history, { start: at, value: m === 'best' ? Math.max(old.value, round(v)) : round(v) });
        }
        const r = withEntry(old?.entries, v);
        if (!r.changed) return history;
        if (!r.entries.length) return (history || []).filter(h => h !== old);
        return pushHistory(history, { start: at, value: measureValue(m, r.entries), entries: r.entries.slice(-PAST_ENTRIES_MAX) });
    };
    const list = parseCounterSteps(c.steps);
    const out: CounterItem = { ...c };
    if (list.length && itemIndex !== undefined && itemIndex >= 0 && itemIndex < list.length) {
        const h = adjust(list[itemIndex]!.history);
        list[itemIndex] = h ? { ...list[itemIndex]!, history: h } : list[itemIndex]!;
        out.steps = list;
    }
    // the counter's own history is the sum of what adds up; a best/latest counter with items keeps it per item only
    if (!list.length || m === 'total') { const h = adjust(c.periodHistory); if (h) out.periodHistory = h; }
    return out;
}



/**
 * Returns the target count active for the given date, accounting for targetHistory.
 */
export function getTargetForDate(counter: CounterItem, dateStr: string): number {
    // counters saved by older versions used `target`
    const base = Number(counter.targetCount ?? (counter as { target?: number }).target ?? 0) || 0;
    if (!counter.targetHistory || counter.targetHistory.length === 0) {
        return base;
    }

    // Sort ascending by effectiveDate
    const sorted = [...counter.targetHistory].sort((a, b) =>
        a.effectiveDate.localeCompare(b.effectiveDate)
    );

    let active = base;
    for (const entry of sorted) {
        if (dateStr >= entry.effectiveDate) {
            active = entry.targetCount;
        }
    }
    return active;
}

/**
 * Space-Saving Rollover:
 * When midnight arrives or when the user opens the app the next day (or after several days),
 * this rolls over elapsed days/weeks into `backlog` without saving unbounded daily logs!
 * Backlog(Day N) = Backlog(Day N - 1) + Target(Day N) - Did(Day N).
 */
export function rolloverCounterIfNeeded(counter: CounterItem, todayStr: string, isActive?: (date: string) => boolean): CounterItem {
    // Any-order umbrella items (e.g. Workout) start each new period at 0 along with the total.
    const rolled = rolloverCounterBase(counter, todayStr, isActive ?? (() => true));
    const periods = (rolled.pastDaysCount || 0) - (counter.pastDaysCount || 0);
    const closed = periods > 0 || (rolled.pastTotalDid || 0) !== (counter.pastTotalDid || 0);
    // Each item carries its own shortfall into the next period (his ask 2026-12-10); beat and best/latest counters carry none.
    const carried = closed && counter.steps?.length && counter.cadence !== 'total' && carriesOver(counter) ? { ...rolled, steps: carryStepsOver(counter, periods) } : rolled;
    return clearStepsIfReset(carried);
}

/**
 * The closed periods' history: the period that just closed, then (entries that add up toward beating the last one
 * only, e.g. sales: nothing sold is a real 0) each skipped active period as 0. A best/latest period with no entry is
 * not recorded, so a missed week never lowers the bar.
 */
function closeHistory(history: PeriodValue[] | undefined, value: number, recordsEmpty: boolean, closedStart: string, closedActive: boolean, skipped: string[], entries?: number[]): PeriodValue[] | undefined {
    let out = history;
    // a best/latest period keeps its entries, so a later past-day untick can take one off (withPastEntry)
    if (value > 0 || (recordsEmpty && closedActive)) out = pushHistory(out, { start: closedStart, value, ...(entries?.length ? { entries: entries.slice(-PAST_ENTRIES_MAX) } : {}) });
    if (recordsEmpty) for (const start of skipped) out = pushHistory(out, { start, value: 0 });
    return out;
}

/**
 * `isActive`: does this day add a target? (D107: a routine counter only on its routine's days and templates; see
 * utils/counterScope). An inactive day adds no target and is not counted as a past day; a count made on it still counts.
 * A week, month or year is active when any of its days is.
 */
function rolloverCounterBase(counter: CounterItem, todayStr: string, isActive: (date: string) => boolean): CounterItem {
    if (counter.cadence === 'total') {
        return {
            ...counter,
            lastActiveDate: counter.lastActiveDate || todayStr,
            todayCount: counter.todayCount || 0,
            backlog: 0,
            pastDaysCount: counter.pastDaysCount || 0,
            pastTotalDid: counter.pastTotalDid || 0,
            todayEvents: counter.todayEvents || []
        };
    }

    if (!counter.lastActiveDate) {
        return {
            ...counter,
            lastActiveDate: todayStr,
            todayCount: counter.todayCount || 0,
            backlog: counter.backlog || 0,
            pastDaysCount: counter.pastDaysCount || 0,
            pastTotalDid: counter.pastTotalDid || 0,
            todayEvents: counter.todayEvents || []
        };
    }

    // one rule for every period: daily (also the default when cadence is missing), Sunday-start weeks, months, years
    const cadence = counter.cadence;
    const lastStart = periodStart(cadence, counter.lastActiveDate);
    const todayStart = periodStart(cadence, todayStr);
    if (lastStart >= todayStart) {
        // same period: a day stays as it is; a longer period moves its last active day to today
        return cadence === 'weekly' || cadence === 'monthly' || cadence === 'yearly' ? { ...counter, lastActiveDate: todayStr } : counter;
    }

    const carry = carriesOver(counter);
    const active = (start: string) => periodIsActive(cadence, start, isActive);
    let runningBacklog = counter.backlog || 0;
    let pastCount = counter.pastDaysCount || 0;
    let pastTotalDid = counter.pastTotalDid || 0;

    // 1. Commit the period that just closed
    const closedActive = active(lastStart);
    const did = counter.todayCount || 0;
    if (carry) runningBacklog += (closedActive ? getTargetForDate(counter, lastStart) : 0) - did;
    if (closedActive) pastCount += 1;
    pastTotalDid += did;

    // 2. Any skipped periods in between, where nothing was done
    const skipped: string[] = [];
    for (let cur = nextPeriodStart(cadence, lastStart); cur < todayStart; cur = nextPeriodStart(cadence, cur)) {
        if (!active(cur)) continue;
        if (carry) runningBacklog += getTargetForDate(counter, cur);
        pastCount += 1;
        skipped.push(cur);
    }

    const out: CounterItem = {
        ...counter,
        lastActiveDate: todayStr,
        todayCount: 0,
        backlog: runningBacklog,
        pastDaysCount: pastCount,
        pastTotalDid,
        todayEvents: []
    };
    if (keepsHistory(counter)) {
        const recordsEmpty = winRule(counter) === 'beat' && measureOf(counter) === 'total';
        // a period that ended before the counter's start day ("Starts on", D115) is not recorded: it sets no bar and no PR
        const started = !(typeof counter.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(counter.startDate)) || periodEnd(cadence, lastStart) >= counter.startDate!;
        const history = closeHistory(counter.periodHistory, started ? did : 0, recordsEmpty, lastStart, closedActive, skipped, started ? counter.entries : undefined);
        if (history) out.periodHistory = history;
        const list = parseCounterSteps(counter.steps);
        if (list.length) {
            const values = started ? itemValues(counter) : [];
            out.steps = list.map(({ entries: _e, done: _d, ...s }, i) => {
                const h = closeHistory(s.history, values[i] || 0, recordsEmpty, lastStart, closedActive, skipped, started ? list[i]!.entries : undefined);
                return h ? { ...s, history: h } : s;
            });
        }
    }
    delete out.entries; // a best/latest counter starts the new period with no entries
    return out;
}

/** Did the counter win in the period holding `dateStr`? Reach: at or over the target; a limit: at or under it; beat: over the bar. */
export function counterMetOn(counter: CounterItem, dateStr: string, isActive?: (date: string) => boolean): boolean {
    const c = rolloverCounterIfNeeded(counter, dateStr, isActive);
    const rule = winRule(c);
    if (rule === 'beat') return beatStatus(c).met;
    const target = c.cadence === 'total' ? Number(c.targetCount) || 0 : getTargetForDate(c, dateStr);
    const count = c.todayCount || 0;
    return rule === 'under' ? count <= target : target > 0 && count >= target;
}

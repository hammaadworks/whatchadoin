/**
 * Counter tools, written once (Phase 4; the MCP's handlers were the reference). Counter maths lives in
 * utils/counterModel (rollover, targets) and utils/counterSteps (items); this file is the tool layer on top.
 */
import type { CounterItem, WhatchadoinState } from '../types/schema.ts';
import type { Routine } from '../types/routine.ts';
import type { CounterEvent, CounterMeasure } from '../types/counter.ts';
import { applyEntry, beatStatus, carriesOver, COUNTER_CADENCES, counterMetOn, getTargetForDate, itemValues, measureOf, measureValue, periodStart, rolloverCounterIfNeeded, winRule, withMeasure, withPastEntry, withWinRule, type WinRule } from '../utils/counterModel.ts';
import { counterActiveOn, counterRoutineIds, counterStartsLater, rolloverScoped } from '../utils/counterScope.ts';
import { startsPublic } from '../utils/publicItems.ts';
import { applyStepDelta, clearStepsIfReset, stepUnit, payStepsOwed, counterStepProgress, counterStepsTotal, findStepIndex, nextCounterStep, parseCounterSteps, rebaseSteps } from '../utils/counterSteps.ts';
import { todayYmd } from '../utils/localDate.ts';
import { findByNameOrId } from '../utils/lookup.ts';
import { deduped, findExisting, newId, normName, pickName, type Inputs, type SharedTool, type ToolCtx } from './common.ts';

const CADENCES: string[] = COUNTER_CADENCES;
const dayOf = (ctx: ToolCtx = {}) => ctx.today ?? todayYmd();
const withCounters = (s: WhatchadoinState, counters: CounterItem[]): WhatchadoinState => ({ ...s, counters });
const replace = (s: WhatchadoinState, c: CounterItem) => withCounters(s, s.counters.map((x) => (x.id === c.id ? c : x)));
const isAnyOrderInput = (v: unknown) => /^any/i.test(String(v ?? '').trim());
/** "reach" / "stay under" / "beat last" (plain words accepted); undefined when not given or not understood. */
function goalInput(v: unknown): WinRule | undefined {
    const t = String(v ?? '').trim().toLowerCase();
    if (/beat|last/.test(t)) return 'beat';
    if (/under|limit|less/.test(t)) return 'under';
    if (/reach|target/.test(t)) return 'reach';
    return undefined;
}
const measureInput = (v: unknown): CounterMeasure | undefined => {
    const t = String(v ?? '').trim().toLowerCase();
    return /best|max|high/.test(t) ? 'best' : /latest|last/.test(t) ? 'latest' : /total|sum|add/.test(t) ? 'total' : undefined;
};
const NEEDS_PERIOD = 'Beat my last one needs a period that starts fresh (daily, weekly, monthly or yearly).';
const PERIOD_WORD: Record<string, string> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };
const newCounterId = (i: Inputs, ctx: ToolCtx) => newId(i, { newId: ctx.newId ?? (() => `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`) });

/** The counter named by the inputs, rolled over to today with its active days (D107), so later steps add no stray target. */
function counterRef(s: WhatchadoinState, i: Inputs, ctx: ToolCtx = {}): CounterItem {
    const c = findByNameOrId(s.counters, i.counterId, i.name);
    if (!c) throw new Error(`Counter '${i.counterId || i.name}' not found.`);
    return rolloverScoped(c, dayOf(ctx), s.routines);
}

/** "Starts on" input: 'YYYY-MM-DD', '' = no start day (null), absent = undefined. */
function startInput(v: unknown): string | null | undefined {
    if (v === undefined) return undefined;
    const d = String(v ?? '').trim();
    if (!d) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('startDate must be YYYY-MM-DD (or empty to count every day).');
    return d;
}

const toList = (v: unknown) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => String(x).trim()).filter(Boolean);

/**
 * D107 scope inputs. `routines`: routine names or ids ('life' or empty = a life counter). `templates`: template names
 * or ids within those routines ('all' or empty = every day). Unknown names are refused. Only the given fields change.
 */
function scopeFields(s: WhatchadoinState, i: Inputs, current: Pick<CounterItem, 'routineIds' | 'templateIds'> = {}): Pick<CounterItem, 'routineIds' | 'templateIds'> {
    let routineIds = counterRoutineIds(current);
    if (i.routines !== undefined) {
        const names = toList(i.routines).filter((x) => x.toLowerCase() !== 'life');
        routineIds = names.map((n) => {
            const r = s.routines.find((x) => x.id === n || normName(x.name) === normName(n));
            if (!r) throw new Error(`Routine '${n}' not found.`);
            return r.id;
        });
    }
    const mine: Routine[] = s.routines.filter((r) => routineIds.includes(r.id));
    let templateIds = (current.templateIds || []).filter((id) => mine.some((r) => (r.templates || []).some((t) => t.id === id)));
    if (i.templates !== undefined) {
        const names = toList(i.templates).filter((x) => x.toLowerCase() !== 'all');
        if (names.length && !routineIds.length) throw new Error('A life counter shows every day; give routines to limit it to templates.');
        templateIds = names.map((n) => {
            const t = mine.flatMap((r) => r.templates || []).find((x) => x.id === n || normName(String(x.name)) === normName(n));
            if (!t) throw new Error(`Template '${n}' not found in ${mine.map((r) => r.name).join(', ')}.`);
            return t.id;
        });
    }
    return { routineIds: routineIds.length ? [...new Set(routineIds)] : undefined, templateIds: templateIds.length ? [...new Set(templateIds)] : undefined };
}

/** Writes the scope onto a counter, dropping empty fields (absent = life / every day). */
function withScope(c: CounterItem, scope: Pick<CounterItem, 'routineIds' | 'templateIds'>): CounterItem {
    const out: CounterItem = { ...c, ...scope };
    if (!out.routineIds) delete out.routineIds;
    if (!out.templateIds) delete out.templateIds;
    return out;
}

/** One audit line in a counter's day log. */
export function counterEvent(amount: number, why: string | undefined, ctx: ToolCtx = {}) {
    const now = ctx.now ?? new Date();
    return {
        id: ctx.newId?.() ?? `ev-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: now.getTime(),
        timeStr: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
        amount,
        ...(why && String(why).trim() ? { why: String(why).trim() } : {})
    };
}

const BURST_MS = 60_000;
const cadenceTotal = (c: CounterItem) => (c.cadence || 'daily') === 'total';

/**
 * Adds a log line, newest first. Taps that add up (his ask 2026-12-16: "a line for 1 rep is ridiculous") join the last
 * line when it is the same item (or the same reason) and its last tap was under a minute ago: 13 taps of +1 = one
 * line of +13, stamped with the latest tap; a tap and its undo cancel out (a line that nets 0 is dropped). A best or
 * latest entry (a set, a weigh-in) and a note line (amount 0) always keep their own line.
 */
export function withLogged(events: CounterEvent[] | undefined, ev: CounterEvent, joinTaps: boolean): CounterEvent[] {
    const list = events || [];
    const last = list[0];
    const joins = joinTaps && !!last && last.amount !== 0 && ev.amount !== 0 && last.why === ev.why
        && ev.timestamp >= last.timestamp && ev.timestamp - last.timestamp <= BURST_MS;
    if (!joins) return [ev, ...list];
    const amount = Math.round((last.amount + ev.amount) * 10000) / 10000;
    return amount === 0 ? list.slice(1) : [{ ...last, amount, timestamp: ev.timestamp, timeStr: ev.timeStr }, ...list.slice(1)];
}

/** Roll over first, then add `delta` (clamped at 0) with an audit event; items move by `itemIndex` when given. */
export function recordCounterDelta(c: CounterItem, delta: number, why: string | undefined, itemIndex: number | undefined, ctx: ToolCtx = {}): CounterItem {
    const rolled = rolloverCounterIfNeeded(c, dayOf(ctx));
    if (measureOf(rolled) !== 'total') {
        // best/latest: +v logs an entry of v, -v takes one entry of v off (a habit step's untick undoes its tick)
        const r = applyEntry(rolled, delta, itemIndex);
        if (!r.changed) return rolled;
        const ev = counterEvent(delta, why || r.itemName, ctx);
        // entryAt: when this period's value last changed, so a merge keeps the later weigh-in (D120)
        const out: CounterItem = { ...rolled, ...r.patch, entryAt: ev.timestamp, todayEvents: [ev, ...(rolled.todayEvents || [])] };
        if (!out.entries) delete out.entries;
        return out;
    }
    const stepped = applyStepDelta(rolled, delta, itemIndex);
    if (stepped.steps && stepped.delta === 0) return { ...rolled, steps: stepped.steps };
    const reason = !why && stepped.itemName && rolled.stepOrder === 'any' ? stepped.itemName : why;
    const todayCount = Math.max(0, Math.round(((rolled.todayCount || 0) + stepped.delta) * 10000) / 10000);
    // log what really moved (a minus below 0 is clamped), so the joined lines always add up to the count
    const applied = Math.round((todayCount - (rolled.todayCount || 0)) * 10000) / 10000;
    const moved = { ...rolled, ...(stepped.steps ? { steps: stepped.steps } : {}), todayCount };
    return applied === 0 ? moved : { ...moved, todayEvents: withLogged(rolled.todayEvents, counterEvent(applied, reason, ctx), true) };
}

/**
 * Is `date` inside the counter's current period (today; this week, month or year; always for a total counter)? Any
 * other day, past or future, moves what is owed instead, so a tick and its later untick always land in the same place.
 */
export const inCurrentPeriod = (c: CounterItem, date: string, today: string) =>
    c.cadence === 'total' || periodStart(c.cadence, date) === periodStart(c.cadence, today);

/**
 * A count for a past period (his pick 2026-12-09: a past day's tick counts for that day): what is owed drops by
 * `delta` (an untick puts it back); today's count and items are untouched. `c` is already rolled over to today.
 */
export function recordPastDelta(c: CounterItem, delta: number, why: string, date: string, ctx: ToolCtx = {}, itemIndex?: number): CounterItem {
    if (!carriesOver(c)) {
        // beat and best/latest counters owe nothing: the tick moves that period's history (see withPastEntry)
        const moved = withPastEntry(c, delta, date, itemIndex);
        return { ...moved, todayEvents: [counterEvent(0, `${why}, for ${date}: ${delta >= 0 ? `+${delta}` : delta}`, ctx), ...(c.todayEvents || [])] };
    }
    const owed = delta >= 0 ? `owed −${delta}` : `owed +${-delta}`;
    return {
        ...c,
        ...(c.steps?.length ? { steps: payStepsOwed(c.steps, delta, itemIndex) } : {}), // a linked item pays its own carried over
        backlog: Math.round(((c.backlog || 0) - delta) * 10000) / 10000,
        pastTotalDid: Math.round(((c.pastTotalDid || 0) + delta) * 10000) / 10000,
        todayEvents: [counterEvent(0, `${why}, for ${date}: ${owed}`, ctx), ...(c.todayEvents || [])]
    };
}

/** Today back to 0 (rolled over first), logged as a manual reset; items restart too. */
export function resetCounter(c: CounterItem, ctx: ToolCtx = {}): CounterItem {
    const rolled = rolloverCounterIfNeeded(c, dayOf(ctx));
    const { entries: _e, ...rest } = rolled; // a best/latest counter's entries go too
    return clearStepsIfReset({ ...rest, todayCount: 0, todayEvents: [counterEvent(-(rolled.todayCount || 0), 'Manual reset', ctx), ...(rolled.todayEvents || [])] });
}

/** A new target from today on; past days keep theirs (a dated history entry wins from today). Total counters just change. */
export function withTargetFromToday(c: CounterItem, target: number, today: string): CounterItem {
    if (c.cadence === 'total') return { ...c, targetCount: target, targetHistory: [], backlog: 0 };
    const history = [...(c.targetHistory || []).filter((h) => h.effectiveDate !== today), { effectiveDate: today, targetCount: target }]
        .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
    return { ...c, targetHistory: history };
}

const GOAL_WORD: Record<WinRule, string> = { reach: 'reach', under: 'stay under', beat: 'beat last' };

function counterView(c: CounterItem, today: string, routines: Routine[]) {
    const target = getTargetForDate(c, today);
    const todayCount = c.todayCount || 0;
    const ids = counterRoutineIds(c);
    const rule = winRule(c);
    const measure = measureOf(c);
    const out: Record<string, unknown> = { id: c.id, name: c.name, cadence: c.cadence || 'daily', measure, goal: GOAL_WORD[rule], unit: c.unit, todayCount, step: c.step || 1, isMet: counterMetOn(c, today), isPublic: !!c.isPublic };
    if (rule === 'beat') {
        // no fixed target, no backlog: this period against the last closed one
        const b = beatStatus(c);
        Object.assign(out, { thisPeriod: b.value, lastPeriod: b.bar, growthPercent: b.growth, record: b.record });
        if (b.newRecord) out.newRecord = true;
        if (b.first) out.firstPeriod = true;
    } else {
        out.targetCount = target;
        if (carriesOver(c)) out.backlog = c.backlog || 0;
    }
    if (measure !== 'total' && !c.steps?.length) out.entries = c.entries || [];
    if (ids.length) {
        out.routines = routines.filter((r) => ids.includes(r.id)).map((r) => r.name);
        if (c.templateIds?.length) out.templates = routines.flatMap((r) => r.templates || []).filter((t) => c.templateIds!.includes(t.id)).map((t) => t.name);
        out.activeToday = counterActiveOn(c, routines, today);
    } else out.scope = 'life';
    if (c.steps?.length && (rule === 'beat' || measure !== 'total')) {
        // each item: its value this period (its best, latest or count), its own bar and whether it beat it
        const values = itemValues(c);
        const bars = rule === 'beat' ? beatStatus(c).items : undefined;
        const key = measure === 'total' ? 'done' : measure;
        out.steps = parseCounterSteps(c.steps).map((st, i) => ({
            name: st.name,
            ...(st.link ? { link: st.link } : {}),
            [key]: values[i] || 0,
            unit: stepUnit(st, c.unit),
            ...(measure !== 'total' ? { entries: st.entries || [] } : {}),
            ...(bars ? { bar: bars[i]!.bar, beaten: bars[i]!.beaten, record: bars[i]!.record, ...(bars[i]!.newRecord ? { newRecord: true } : {}) } : { target: st.target })
        }));
    } else if (c.steps?.length) {
        const pr = counterStepProgress(c, todayCount);
        out.stepOrder = c.stepOrder === 'any' ? 'any' : 'in order';
        out.steps = parseCounterSteps(c.steps).map((st, i) => ({ ...st, done: pr?.perStep[i] ?? 0, unit: stepUnit(st, c.unit) }));
        out.nextStep = nextCounterStep(c, todayCount);
    }
    const startsOn = counterStartsLater(c, today);
    if (startsOn) out.startsOn = startsOn;
    if (c.notes) out.notes = c.notes;
    return out;
}

export const counterTools = {
    read_counters: (s, _i, ctx) => {
        const today = dayOf(ctx);
        const counters = s.counters.map((c) => counterView(rolloverScoped(c, today, s.routines), today, s.routines)); // display only; not written
        return { result: { totalCounters: counters.length, counters } };
    },

    update_counter: (s, i, ctx = {}) => {
        if (i.delta === undefined) throw new Error('delta is required.');
        const delta = Number(i.delta);
        if (!Number.isFinite(delta)) throw new Error('delta must be a number.');
        const target = counterRef(s, i, ctx);
        let itemIndex: number | undefined;
        if (i.item !== undefined && i.item !== '') {
            if (!target.steps?.length) throw new Error(`Counter '${target.name}' has no items.`);
            itemIndex = findStepIndex(target.steps, i.item);
            if (itemIndex === -1) throw new Error(`Item '${i.item}' not found in '${target.name}'. Items: ${parseCounterSteps(target.steps).map((x) => x.name).join(', ')}.`);
            if (target.stepOrder !== 'any') throw new Error(`'${target.name}' counts its items in order; leave out item.`);
        }
        const measure = measureOf(target);
        if (measure !== 'total') {
            // best/latest: the delta is one entry (a set of 8, a weigh-in), on one item when the counter has items
            if (target.steps?.length && itemIndex === undefined) throw new Error(`'${target.name}' keeps each item's own ${measure}; give item (${parseCounterSteps(target.steps).map((x) => x.name).join(', ')}).`);
            const updated = recordCounterDelta(target, delta, i.why ?? i.note, itemIndex, ctx);
            if (updated === target || updated.todayEvents === target.todayEvents) throw new Error(`No entry of ${-delta} to take off '${target.name}' this period.`);
            const item = itemIndex !== undefined ? parseCounterSteps(updated.steps)[itemIndex]! : undefined;
            const value = item ? measureValue(measure, item.entries) : updated.todayCount || 0;
            const word = PERIOD_WORD[updated.cadence] ? ` this ${PERIOD_WORD[updated.cadence]}` : '';
            const bar = winRule(updated) === 'beat' ? (item ? beatStatus(updated).items?.[itemIndex!]?.bar : beatStatus(updated).bar) : undefined;
            const barNote = bar === undefined ? '' : bar === null ? ' (first period: setting the bar)' : ` (bar ${bar}${value > bar ? ', beaten' : ''})`;
            const message = `${delta > 0 ? `Logged ${delta}` : `Took off an entry of ${-delta}`} on '${updated.name}${item ? ` › ${item.name}` : ''}': ${measure}${word} ${value} ${stepUnit(item, updated.unit)}`.trim() + barNote + '.';
            return { state: replace(s, updated), result: { success: true, counter: updated, message } };
        }
        const updated = recordCounterDelta(target, delta, i.why ?? i.note, itemIndex, ctx);
        const next = nextCounterStep(updated, updated.todayCount || 0);
        const stepNote = updated.steps?.length ? (next ? ` Now: ${next}.` : ' All items done.') : '';
        const message = `Updated counter '${updated.name}' by ${delta > 0 ? `+${delta}` : delta}: today ${updated.todayCount}/${getTargetForDate(updated, dayOf(ctx))} ${updated.unit || ''}`.trim() + '.' + stepNote;
        return { state: replace(s, updated), result: { success: true, counter: updated, nextStep: updated.steps?.length ? next : undefined, message } };
    },

    reset_counter: (s, i, ctx = {}) => {
        const rolled = counterRef(s, i, ctx);
        if (i.clearBacklog) {
            const cleared = { ...rolled, backlog: 0, ...(rolled.steps?.length ? { steps: rolled.steps.map(({ owed: _o, ...x }) => x) } : {}) };
            return { state: replace(s, cleared), result: { success: true, counter: cleared, message: `Cleared the carried-over amount for counter '${rolled.name}'.` } };
        }
        const reset = resetCounter(rolled, ctx);
        return { state: replace(s, reset), result: { success: true, counter: reset, message: `Reset counter '${rolled.name}' to 0.` } };
    },

    add_counter: (s, i, ctx = {}) => {
        const name = pickName(i);
        if (!name) throw new Error('name is required.');
        const existing = findExisting(s.counters, i, (c) => normName(c.name), normName(name));
        if (existing) return { result: deduped('counter', existing.name, existing) };
        const steps = parseCounterSteps(i.steps);
        const scope = scopeFields(s, i);
        const cadence = CADENCES.includes(i.cadence) ? i.cadence : 'daily';
        const rule = goalInput(i.goal) ?? (i.isNegative === true ? 'under' : 'reach');
        const measure = measureInput(i.measure) ?? 'total';
        if (rule === 'beat' && cadence === 'total') throw new Error(NEEDS_PERIOD);
        // best/latest items each keep their own entries, so they are counted one by one
        const anyOrder = isAnyOrderInput(i.stepOrder) || (steps.length > 0 && measure !== 'total');
        const startDate = cadence === 'total' ? undefined : startInput(i.startDate) || dayOf(ctx);
        const counter: CounterItem = withScope({
            id: newCounterId(i, ctx),
            name,
            cadence,
            // a beat counter has no fixed target: its bar is its last period
            targetCount: rule === 'beat' ? 0 : counterStepsTotal(steps) || Number(i.targetCount ?? i.target) || 100,
            unit: i.unit || 'reps',
            step: Number(i.step) || 1,
            ...(steps.length ? { steps, ...(anyOrder ? { stepOrder: 'any' as const } : {}) } : {}),
            ...(rule === 'under' ? { isNegative: true } : rule === 'beat' ? { beatLast: true as const } : {}),
            ...(measure !== 'total' ? { measure } : {}),
            quickSteps: [1, 5, 10, 25],
            color: i.color || '#00F5D4',
            notes: i.notes || '',
            createdAt: (ctx.now ?? new Date()).getTime(),
            todayCount: 0,
            backlog: 0,
            lastActiveDate: dayOf(ctx),
            pastDaysCount: 0,
            pastTotalDid: 0,
            todayEvents: [],
            ...(startDate ? { startDate } : {}),
            isPublic: startsPublic('counter', i.isPublic)
        }, scope);
        const aim = rule === 'beat' ? `beat last ${PERIOD_WORD[cadence]}` : `${rule === 'under' ? 'limit' : 'target'} ${counter.targetCount}`;
        const starts = startDate && startDate > dayOf(ctx) ? `, starts ${startDate}` : '';
        return { state: withCounters(s, [...s.counters, counter]), result: { success: true, counter, message: `Added counter '${name}' (${aim}${measure !== 'total' ? `, keeps the ${measure} entry` : ''}${starts}).` } };
    },

    edit_counter: (s, i, ctx = {}) => {
        const today = dayOf(ctx);
        let c: CounterItem = { ...counterRef(s, i, ctx) };
        const changed: string[] = [];
        const newName = typeof i.newName === 'string' ? i.newName.trim() : '';
        if (newName && newName !== c.name) { c.name = newName; changed.push('name'); }
        const rule = goalInput(i.goal) ?? (typeof i.isNegative === 'boolean' ? (i.isNegative ? 'under' : 'reach') : winRule(c));
        if ((CADENCES.includes(i.cadence) ? i.cadence : c.cadence) === 'total' && rule === 'beat') throw new Error(NEEDS_PERIOD);
        if (CADENCES.includes(i.cadence) && i.cadence !== c.cadence) { c.cadence = i.cadence; changed.push('cadence'); }
        if (c.cadence === 'total' && c.startDate !== undefined) delete c.startDate; // a never-reset counter has no start day
        if (rule !== winRule(c)) { c = withWinRule(c, rule); changed.push('goal'); }
        if (typeof i.unit === 'string' && i.unit.trim()) { c.unit = i.unit.trim(); changed.push('unit'); }
        if (typeof i.color === 'string' && i.color.trim()) { c.color = i.color.trim(); changed.push('color'); }
        if (typeof i.notes === 'string') { c.notes = i.notes.trim() || undefined; changed.push('notes'); }
        if (typeof i.isPublic === 'boolean' && i.isPublic !== !!c.isPublic) { c.isPublic = i.isPublic; changed.push('isPublic'); }
        const start = startInput(i.startDate);
        if (start !== undefined && c.cadence !== 'total' && start !== (c.startDate || null)) { c.startDate = start ?? ''; changed.push('startDate'); } // '' = cleared, kept so a sync merge cannot restore the old date
        if (i.routines !== undefined || i.templates !== undefined) { c = withScope(c, scopeFields(s, i, c)); changed.push(i.routines !== undefined ? 'routines' : 'templates'); }
        const orderGiven = i.stepOrder !== undefined && i.stepOrder !== '';
        if (i.steps !== undefined || orderGiven) {
            const rolled = c;
            // best/latest items each keep their own entries, so they stay counted one by one
            const nextOrder = measureOf(c) !== 'total' || (orderGiven ? isAnyOrderInput(i.stepOrder) : c.stepOrder === 'any') ? 'any' : undefined;
            const rebased = rebaseSteps(rolled, i.steps !== undefined ? i.steps : rolled.steps, nextOrder);
            c = { ...rolled };
            if (rebased.steps.length) {
                c.steps = rebased.steps;
                c.todayCount = rebased.todayCount;
                if (nextOrder === 'any') c.stepOrder = 'any'; else delete c.stepOrder;
                if (winRule(c) !== 'beat' && getTargetForDate(c, today) !== counterStepsTotal(c.steps)) c = withTargetFromToday(c, counterStepsTotal(c.steps), today);
            } else { delete c.steps; delete c.stepOrder; if (measureOf(c) !== 'total') c.todayCount = measureValue(measureOf(c), c.entries); }
            changed.push(i.steps !== undefined ? 'steps' : 'stepOrder');
        }
        const measure = measureInput(i.measure);
        if (measure && measure !== measureOf(c)) { c = withMeasure(c, measure); changed.push('measure'); }
        if (i.step !== undefined && Number(i.step) > 0) { c.step = Number(i.step); changed.push('step'); }
        if (winRule(c) !== 'beat' && !c.steps?.length && i.targetCount !== undefined && Number(i.targetCount) > 0) { c = withTargetFromToday(c, Number(i.targetCount), today); changed.push('targetCount'); }
        if (!changed.length) return { result: { success: true, counter: c, message: `Nothing to change on counter '${c.name}'.` } };
        return { state: replace(s, c), result: { success: true, counter: c, changed, message: `Edited counter '${c.name}' (${changed.join(', ')}).` } };
    },

    /** Clubs several counters under one umbrella counter with items (e.g. Pullups, Pushups, ... -> Workout). */
    merge_counters: (s, i, ctx = {}) => {
        const name = pickName(i);
        if (!name) throw new Error("name (the umbrella counter's name) is required.");
        const refs: string[] = Array.isArray(i.counters) ? i.counters.map(String) : [];
        if (refs.length < 2) throw new Error('counters must list at least 2 counter ids or names.');
        const today = dayOf(ctx);
        const all = s.counters;
        const sources = refs.map((r) => {
            const hit = all.find((c) => c.id === r) || all.find((c) => normName(c.name) === normName(r));
            if (!hit) throw new Error(`Counter '${r}' not found.`);
            return rolloverScoped(hit, today, s.routines);
        });
        if (new Set(sources.map((x) => x.id)).size !== sources.length) throw new Error('A counter is listed twice.');
        if (sources.some((x) => x.steps?.length)) throw new Error('Counters that already have items cannot be merged; edit them instead.');
        if (sources.some((x) => !carriesOver(x))) throw new Error('Only counters whose entries add up toward a target or limit can be merged.');
        const cadences = new Set(sources.map((x) => x.cadence || 'daily'));
        if (cadences.size > 1) throw new Error(`All counters must share one cadence (got ${[...cadences].join(', ')}).`);
        const clash = all.find((c) => normName(c.name) === normName(name) && !sources.some((x) => x.id === c.id));
        if (clash) throw new Error(`A counter named '${clash.name}' already exists.`);
        const anyOrder = !/^in/i.test(String(i.stepOrder ?? 'any'));
        const steps = sources.map((x) => ({
            name: x.name,
            target: Math.max(1, Math.round(getTargetForDate(x, today))),
            ...((x.step || 1) !== 1 ? { step: x.step } : {}),
            ...(anyOrder && x.todayCount ? { done: x.todayCount } : {}),
            ...(i.keepBacklog === true && x.backlog ? { owed: x.backlog } : {})
        }));
        const keepBacklog = i.keepBacklog === true;
        const notes = [i.notes, ...sources.filter((x) => x.notes).map((x) => `${x.name}: ${x.notes}`)].filter(Boolean).join(' · ');
        const sum = (f: (x: CounterItem) => number) => sources.reduce((a, x) => a + f(x), 0);
        const umbrella: CounterItem = {
            id: newCounterId(i, ctx),
            name,
            cadence: sources[0]!.cadence || 'daily',
            targetCount: steps.reduce((a, x) => a + x.target, 0),
            unit: i.unit || (new Set(sources.map((x) => x.unit || 'reps')).size === 1 ? sources[0]!.unit || 'reps' : 'reps'),
            step: 1,
            quickSteps: [1, 5, 10, 25],
            color: i.color || sources[0]!.color || '#00F5D4',
            ...(notes ? { notes } : {}),
            steps,
            ...(anyOrder ? { stepOrder: 'any' as const } : {}),
            // the earliest start; '' (cleared = every day) on any source wins; a counter from before start days began today
            ...(cadenceTotal(sources[0]!) ? {} : { startDate: sources.some((x) => x.startDate === '') ? '' : sources.map((x) => x.startDate || today).sort()[0] }),
            createdAt: (ctx.now ?? new Date()).getTime(),
            todayCount: sum((x) => x.todayCount || 0),
            backlog: keepBacklog ? sum((x) => x.backlog || 0) : 0,
            lastActiveDate: today,
            pastDaysCount: keepBacklog ? Math.max(...sources.map((x) => x.pastDaysCount || 0)) : 0,
            pastTotalDid: keepBacklog ? sum((x) => x.pastTotalDid || 0) : 0,
            todayEvents: [counterEvent(0, `Merged from ${sources.map((x) => x.name).join(', ')}${keepBacklog ? '' : ' (backlogs reset)'}`, ctx)]
        };
        const ids = new Set(sources.map((x) => x.id));
        const firstIdx = all.findIndex((c) => c.id === sources[0]!.id);
        const kept = all.filter((c) => !ids.has(c.id));
        kept.splice(all.slice(0, firstIdx).filter((c) => !ids.has(c.id)).length, 0, umbrella);
        const message = `Merged ${sources.length} counters into '${name}' (${anyOrder ? 'any order' : 'in order'}, target ${umbrella.targetCount}${keepBacklog ? `, backlog ${umbrella.backlog}` : ', backlogs reset'}).`;
        return { state: withCounters(s, kept), result: { success: true, counter: umbrella, removed: sources.map((x) => x.name), message } };
    },

    delete_counter: (s, i, ctx = {}) => {
        const target = counterRef(s, i, ctx);
        return { state: withCounters(s, s.counters.filter((c) => c.id !== target.id)), result: { success: true, counter: target, message: `Deleted counter '${target.name}'.` } };
    }
} satisfies Record<string, SharedTool>;

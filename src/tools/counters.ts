/**
 * Counter tools, written once (Phase 4; the MCP's handlers were the reference). Counter maths lives in
 * utils/counterModel (rollover, targets) and utils/counterSteps (items); this file is the tool layer on top.
 */
import type { CounterItem, WhatchadoinState } from '../types/schema.ts';
import { getTargetForDate, rolloverCounterIfNeeded } from '../utils/counterModel.ts';
import { applyStepDelta, clearStepsIfReset, counterStepProgress, counterStepsTotal, findStepIndex, nextCounterStep, parseCounterSteps, rebaseSteps } from '../utils/counterSteps.ts';
import { todayYmd } from '../utils/localDate.ts';
import { findByNameOrId } from '../utils/lookup.ts';
import { deduped, findExisting, newId, normName, pickName, type Inputs, type SharedTool, type ToolCtx } from './common.ts';

const CADENCES = ['daily', 'weekly', 'total'];
const dayOf = (ctx: ToolCtx = {}) => ctx.today ?? todayYmd();
const withCounters = (s: WhatchadoinState, counters: CounterItem[]): WhatchadoinState => ({ ...s, counters });
const replace = (s: WhatchadoinState, c: CounterItem) => withCounters(s, s.counters.map((x) => (x.id === c.id ? c : x)));
const isAnyOrderInput = (v: unknown) => /^any/i.test(String(v ?? '').trim());
const newCounterId = (i: Inputs, ctx: ToolCtx) => newId(i, { newId: ctx.newId ?? (() => `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`) });

function counterRef(s: WhatchadoinState, i: Inputs): CounterItem {
    const c = findByNameOrId(s.counters, i.counterId, i.name);
    if (!c) throw new Error(`Counter '${i.counterId || i.name}' not found.`);
    return c;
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

/** Roll over first, then add `delta` (clamped at 0) with an audit event; items move by `itemIndex` when given. */
export function recordCounterDelta(c: CounterItem, delta: number, why: string | undefined, itemIndex: number | undefined, ctx: ToolCtx = {}): CounterItem {
    const rolled = rolloverCounterIfNeeded(c, dayOf(ctx));
    const stepped = applyStepDelta(rolled, delta, itemIndex);
    if (stepped.steps && stepped.delta === 0) return { ...rolled, steps: stepped.steps };
    const reason = !why && stepped.itemName && rolled.stepOrder === 'any' ? stepped.itemName : why;
    const todayCount = Math.max(0, Math.round(((rolled.todayCount || 0) + stepped.delta) * 10000) / 10000);
    return { ...rolled, ...(stepped.steps ? { steps: stepped.steps } : {}), todayCount, todayEvents: [counterEvent(stepped.delta, reason, ctx), ...(rolled.todayEvents || [])] };
}

/** Today back to 0 (rolled over first), logged as a manual reset; items restart too. */
export function resetCounter(c: CounterItem, ctx: ToolCtx = {}): CounterItem {
    const rolled = rolloverCounterIfNeeded(c, dayOf(ctx));
    return clearStepsIfReset({ ...rolled, todayCount: 0, todayEvents: [counterEvent(-(rolled.todayCount || 0), 'Manual reset', ctx), ...(rolled.todayEvents || [])] });
}

/** A new target from today on; past days keep theirs (a dated history entry wins from today). Total counters just change. */
export function withTargetFromToday(c: CounterItem, target: number, today: string): CounterItem {
    if (c.cadence === 'total') return { ...c, targetCount: target, targetHistory: [], backlog: 0 };
    const history = [...(c.targetHistory || []).filter((h) => h.effectiveDate !== today), { effectiveDate: today, targetCount: target }]
        .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
    return { ...c, targetHistory: history };
}

function counterView(c: CounterItem, today: string) {
    const target = getTargetForDate(c, today);
    const todayCount = c.todayCount || 0;
    const out: Record<string, unknown> = { id: c.id, name: c.name, cadence: c.cadence || 'daily', targetCount: target, unit: c.unit, todayCount, backlog: c.backlog || 0, step: c.step || 1, isMet: todayCount >= target };
    if (c.steps?.length) {
        const pr = counterStepProgress(c, todayCount);
        out.stepOrder = c.stepOrder === 'any' ? 'any' : 'in order';
        out.steps = parseCounterSteps(c.steps).map((st, i) => ({ ...st, done: pr?.perStep[i] ?? 0 }));
        out.nextStep = nextCounterStep(c, todayCount);
    }
    if (c.notes) out.notes = c.notes;
    return out;
}

export const counterTools = {
    read_counters: (s, _i, ctx) => {
        const today = dayOf(ctx);
        const counters = s.counters.map((c) => counterView(rolloverCounterIfNeeded(c, today), today)); // display only; not written
        return { result: { totalCounters: counters.length, counters } };
    },

    update_counter: (s, i, ctx = {}) => {
        if (i.delta === undefined) throw new Error('delta is required.');
        const delta = Number(i.delta);
        if (!Number.isFinite(delta)) throw new Error('delta must be a number.');
        const target = counterRef(s, i);
        let itemIndex: number | undefined;
        if (i.item !== undefined && i.item !== '') {
            if (!target.steps?.length) throw new Error(`Counter '${target.name}' has no items.`);
            itemIndex = findStepIndex(target.steps, i.item);
            if (itemIndex === -1) throw new Error(`Item '${i.item}' not found in '${target.name}'. Items: ${parseCounterSteps(target.steps).map((x) => x.name).join(', ')}.`);
            if (target.stepOrder !== 'any') throw new Error(`'${target.name}' counts its items in order; leave out item.`);
        }
        const updated = recordCounterDelta(target, delta, i.why ?? i.note, itemIndex, ctx);
        const next = nextCounterStep(updated, updated.todayCount || 0);
        const stepNote = updated.steps?.length ? (next ? ` Now: ${next}.` : ' All items done.') : '';
        const message = `Updated counter '${updated.name}' by ${delta > 0 ? `+${delta}` : delta}: today ${updated.todayCount}/${getTargetForDate(updated, dayOf(ctx))} ${updated.unit || ''}`.trim() + '.' + stepNote;
        return { state: replace(s, updated), result: { success: true, counter: updated, nextStep: updated.steps?.length ? next : undefined, message } };
    },

    reset_counter: (s, i, ctx = {}) => {
        const rolled = rolloverCounterIfNeeded(counterRef(s, i), dayOf(ctx));
        if (i.clearBacklog) {
            const cleared = { ...rolled, backlog: 0 };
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
        const counter: CounterItem = {
            id: newCounterId(i, ctx),
            name,
            cadence: CADENCES.includes(i.cadence) ? i.cadence : 'daily',
            targetCount: counterStepsTotal(steps) || Number(i.targetCount ?? i.target) || 100,
            unit: i.unit || 'reps',
            step: Number(i.step) || 1,
            ...(steps.length ? { steps, ...(isAnyOrderInput(i.stepOrder) ? { stepOrder: 'any' as const } : {}) } : {}),
            quickSteps: [1, 5, 10, 25],
            color: i.color || '#00F5D4',
            notes: i.notes || '',
            createdAt: (ctx.now ?? new Date()).getTime(),
            todayCount: 0,
            backlog: 0,
            lastActiveDate: dayOf(ctx),
            pastDaysCount: 0,
            pastTotalDid: 0,
            todayEvents: []
        };
        return { state: withCounters(s, [...s.counters, counter]), result: { success: true, counter, message: `Added counter '${name}' with target ${counter.targetCount}.` } };
    },

    edit_counter: (s, i, ctx = {}) => {
        const today = dayOf(ctx);
        let c: CounterItem = { ...counterRef(s, i) };
        const changed: string[] = [];
        const newName = typeof i.newName === 'string' ? i.newName.trim() : '';
        if (newName && newName !== c.name) { c.name = newName; changed.push('name'); }
        if (CADENCES.includes(i.cadence) && i.cadence !== c.cadence) { c.cadence = i.cadence; changed.push('cadence'); }
        if (typeof i.unit === 'string' && i.unit.trim()) { c.unit = i.unit.trim(); changed.push('unit'); }
        if (typeof i.color === 'string' && i.color.trim()) { c.color = i.color.trim(); changed.push('color'); }
        if (typeof i.notes === 'string') { c.notes = i.notes.trim() || undefined; changed.push('notes'); }
        if (typeof i.isNegative === 'boolean') { c.isNegative = i.isNegative; changed.push('isNegative'); }
        const orderGiven = i.stepOrder !== undefined && i.stepOrder !== '';
        if (i.steps !== undefined || orderGiven) {
            const rolled = rolloverCounterIfNeeded(c, today);
            const nextOrder = orderGiven ? (isAnyOrderInput(i.stepOrder) ? 'any' : undefined) : c.stepOrder;
            const rebased = rebaseSteps(rolled, i.steps !== undefined ? i.steps : rolled.steps, nextOrder);
            c = { ...rolled };
            if (rebased.steps.length) {
                c.steps = rebased.steps;
                c.todayCount = rebased.todayCount;
                if (nextOrder === 'any') c.stepOrder = 'any'; else delete c.stepOrder;
                if (getTargetForDate(c, today) !== counterStepsTotal(c.steps)) c = withTargetFromToday(c, counterStepsTotal(c.steps), today);
            } else { delete c.steps; delete c.stepOrder; }
            changed.push(i.steps !== undefined ? 'steps' : 'stepOrder');
        }
        if (i.step !== undefined && Number(i.step) > 0) { c.step = Number(i.step); changed.push('step'); }
        if (!c.steps?.length && i.targetCount !== undefined && Number(i.targetCount) > 0) { c = withTargetFromToday(c, Number(i.targetCount), today); changed.push('targetCount'); }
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
            return rolloverCounterIfNeeded(hit, today);
        });
        if (new Set(sources.map((x) => x.id)).size !== sources.length) throw new Error('A counter is listed twice.');
        if (sources.some((x) => x.steps?.length)) throw new Error('Counters that already have items cannot be merged; edit them instead.');
        const cadences = new Set(sources.map((x) => x.cadence || 'daily'));
        if (cadences.size > 1) throw new Error(`All counters must share one cadence (got ${[...cadences].join(', ')}).`);
        const clash = all.find((c) => normName(c.name) === normName(name) && !sources.some((x) => x.id === c.id));
        if (clash) throw new Error(`A counter named '${clash.name}' already exists.`);
        const anyOrder = !/^in/i.test(String(i.stepOrder ?? 'any'));
        const steps = sources.map((x) => ({
            name: x.name,
            target: Math.max(1, Math.round(getTargetForDate(x, today))),
            ...((x.step || 1) !== 1 ? { step: x.step } : {}),
            ...(anyOrder && x.todayCount ? { done: x.todayCount } : {})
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
            startDate: sources.map((x) => x.startDate || today).sort()[0],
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

    delete_counter: (s, i) => {
        const target = counterRef(s, i);
        return { state: withCounters(s, s.counters.filter((c) => c.id !== target.id)), result: { success: true, counter: target, message: `Deleted counter '${target.name}'.` } };
    }
} satisfies Record<string, SharedTool>;

import type { CounterItem, CounterStep } from '../types/counter';

// Umbrella counters: one counter holding named items, each with its own count.
// - In order (default, e.g. Face Zikr): todayCount is the running total; it fills item 1, then item 2, ...
// - Any order (stepOrder 'any', e.g. Workout): each item keeps its own `done`; todayCount = the sum.
// Shared by the app (counterStore, CountersPane, WebMCP) and the MCP server.

type StepsHolder = Pick<CounterItem, 'steps' | 'stepOrder' | 'todayCount'>;

const LINK_SUFFIX = /\s*<?(https?:\/\/[^\s<>]+)>?\s*$/i;           // "Pull-ups x10 https://..." -> its demo link
const UNIT_SUFFIX = /\s*\[([^\]]*)\]\s*$/;                         // "Dead hang x30 +5 [sec]" -> its own unit 'sec'
const STEP_SUFFIX = /\s+\+\s*(\d+(?:\.\d+)?)\s*$/;                  // "Pushups x52 +4" -> tap step 4
const COUNT_SUFFIX = /\s*(?:[x×*|]\s*|:\s*)(\d+)\s*$/i;            // "Alhamdulillah x100", "| 100", ": 100"

const posInt = (v: unknown, d: number) => { const n = Math.floor(Number(v)); return n > 0 ? n : d; };

/** A demo link kept only when it is a real http(s) address: no javascript:, no vault paths. */
export function safeStepLink(v: unknown): string | undefined {
    if (typeof v !== 'string') return undefined;
    const t = v.trim();
    if (!/^https?:\/\//i.test(t)) return undefined;
    try { return new URL(t).href; } catch { return undefined; }
}

/** A name for a line that is only a link (never dropped): the file name without its extension, else the site. */
function linkName(href: string): string {
    const u = new URL(href);
    const seg = u.pathname.split('/').filter(Boolean).pop() || '';
    let raw = seg;
    try { raw = decodeURIComponent(seg); } catch { /* a bad % escape: keep the segment as typed */ }
    const file = raw.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[-_]+/g, ' ').trim();
    return file || u.hostname.replace(/^www\./, '');
}

/** One item from "Name x100 +4 [unit] https://demo", "Name | 100", "Name: 100", a plain name (target 1) or an object. */
function toStep(raw: unknown): CounterStep | null {
    if (raw && typeof raw === 'object') {
        const o = raw as Partial<CounterStep>;
        const name = String(o.name ?? '').trim();
        if (!name) return null;
        const s: CounterStep = { name, target: posInt(o.target, 1) };
        if (Number(o.step) > 0) s.step = Number(o.step);
        if (typeof o.unit === 'string' && o.unit.trim()) s.unit = o.unit.trim();
        const link = safeStepLink(o.link);
        if (link) s.link = link;
        if (Number(o.done) > 0) s.done = Number(o.done);
        if (Number(o.owed)) s.owed = Number(o.owed);
        // best/latest counters keep each item's entries and closed periods (the bar to beat)
        const entries = Array.isArray(o.entries) ? o.entries.map(Number).filter(n => Number.isFinite(n) && n > 0) : [];
        if (entries.length) s.entries = entries;
        const history = Array.isArray(o.history) ? o.history.filter(h => h && typeof h.start === 'string' && Number.isFinite(Number(h.value))).map(h => ({ start: h.start, value: Number(h.value), ...(Array.isArray(h.entries) && h.entries.length ? { entries: h.entries.map(Number).filter(n => Number.isFinite(n) && n > 0) } : {}) })) : [];
        if (history.length) s.history = history;
        return s;
    }
    let text = String(raw ?? '').trim();
    if (!text) return null;
    let link: string | undefined;
    const lm = text.match(LINK_SUFFIX);
    // only a safe link leaves the text; anything else stays as the item's words, never lost silently
    if (lm && (link = safeStepLink(lm[1]))) {
        text = text.slice(0, lm.index).trim();
        if (!text) return { name: linkName(link), target: 1, link }; // a file name is a name, never a count ("squat-x20.gif")
    }
    let unit: string | undefined;
    const um = text.match(UNIT_SUFFIX);
    if (um) { unit = um[1]!.trim() || undefined; text = text.slice(0, um.index).trim(); }
    let step: number | undefined;
    const sm = text.match(STEP_SUFFIX);
    if (sm) { step = Number(sm[1]); text = text.slice(0, sm.index).trim(); }
    const m = text.match(COUNT_SUFFIX);
    const name = (m ? text.slice(0, m.index) : text).trim();
    if (!name) return null;
    const s: CounterStep = { name, target: m ? posInt(m[1], 1) : 1 };
    if (step && step > 0) s.step = step;
    if (unit) s.unit = unit;
    if (link) s.link = link;
    return s;
}

/** Clean items from user or agent input: an array (strings or objects) or newline-separated text. Blank lines are dropped. */
export function parseCounterSteps(input: unknown): CounterStep[] {
    const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/\r?\n/) : [];
    return raw.map(toStep).filter((s): s is CounterStep => s !== null);
}

/** Items as editable text, one per line ("Pushups x52 +4", "Dead hang x30 [sec] https://demo"; a target of 1 and a step of 1 are left off). */
export function formatCounterSteps(steps: unknown): string {
    return parseCounterSteps(steps)
        .map(s => `${s.name}${s.target > 1 ? ` x${s.target}` : ''}${s.step && s.step !== 1 ? ` +${s.step}` : ''}${s.unit ? ` [${s.unit}]` : ''}${s.link ? ` ${s.link}` : ''}`)
        .join('\n');
}

/** An item's unit: its own, else the counter's. */
export const stepUnit = (s: Pick<CounterStep, 'unit'> | undefined, counterUnit: string | undefined) => s?.unit || counterUnit || '';

/** Total of all item targets: the counter's target when it has items. */
export function counterStepsTotal(steps: unknown): number {
    return parseCounterSteps(steps).reduce((sum, s) => sum + s.target, 0);
}

const round = (n: number) => Math.round(n * 10000) / 10000;

/** An item's carried over from past periods, less what it did today beyond its target (his pick B, 2026-12-10). */
export const stepCarried = (s: CounterStep, did: number) => round((s.owed || 0) - Math.max(0, did - s.target));

/** In-order split of a running total across items: [100, 100, 37, 0, ...]. Any extra beyond the total goes on the last item. */
function splitInOrder(list: CounterStep[], count: number): number[] {
    let left = Math.max(0, count);
    const per = list.map(s => { const n = Math.min(s.target, left); left -= n; return n; });
    if (left > 0 && per.length) per[per.length - 1]! += left;
    return per;
}

export interface CounterStepProgress {
    index: number;        // first unfinished item (0-based); equals the item count when all are done
    name: string | null;  // that item's name, null when all are done
    done: number;         // its count
    target: number;       // its target
    allDone: boolean;
    finished: number;     // how many items reached their target
    perStep: number[];    // count reached in each item
}

/** Where a counter's items stand. `count` is the counter's total for the period. */
export function counterStepProgress(c: Pick<CounterItem, 'steps' | 'stepOrder'>, count: number): CounterStepProgress | null {
    const list = parseCounterSteps(c.steps);
    if (list.length === 0) return null;
    const perStep = c.stepOrder === 'any' ? list.map(s => s.done || 0) : splitInOrder(list, count);
    const finished = perStep.filter((n, i) => n >= list[i]!.target).length;
    const index = perStep.findIndex((n, i) => n < list[i]!.target);
    if (index === -1) return { index: list.length, name: null, done: 0, target: 0, allDone: true, finished, perStep };
    return { index, name: list[index]!.name, done: perStep[index]!, target: list[index]!.target, allDone: false, finished, perStep };
}

/** Short text for agents: "Alhamdulillah 37/100 (step 3 of 10)", "Workout: 4 of 9 items done", or null. */
export function nextCounterStep(c: Pick<CounterItem, 'steps' | 'stepOrder'>, count: number): string | null {
    const p = counterStepProgress(c, count);
    if (!p || p.allDone) return null;
    const list = parseCounterSteps(c.steps);
    const total = list.length;
    const unit = list[p.index]?.unit ? ` ${list[p.index]!.unit}` : ''; // an item's own unit (e.g. sec) is said; the counter's is implied
    if (c.stepOrder === 'any') return `${p.finished} of ${total} items done; next unfinished: ${p.name} ${p.done}/${p.target}${unit}`;
    return p.target > 1 ? `${p.name} ${p.done}/${p.target}${unit} (step ${p.index + 1} of ${total})` : `${p.name} (step ${p.index + 1} of ${total})`;
}

/** Find an item by 0-based index, 1-based number string, or name (exact, then contains). */
export function findStepIndex(steps: unknown, item: unknown): number {
    const list = parseCounterSteps(steps);
    if (typeof item === 'number' && Number.isInteger(item)) return item >= 0 && item < list.length ? item : -1;
    const q = String(item ?? '').trim().toLowerCase();
    if (!q) return -1;
    if (/^\d+$/.test(q)) { const i = Number(q) - 1; return i >= 0 && i < list.length ? i : -1; }
    const exact = list.findIndex(s => s.name.toLowerCase() === q);
    return exact !== -1 ? exact : list.findIndex(s => s.name.toLowerCase().includes(q));
}

/**
 * Apply a tap to an umbrella. Any-order: the delta lands on `itemIndex`, or on the first unfinished item
 * (a minus comes off the last item that has a count). Returns the new items and the delta actually applied
 * (a minus never takes an item below 0). In-order counters need no item change.
 */
export function applyStepDelta(c: StepsHolder, delta: number, itemIndex?: number): { steps?: CounterStep[]; delta: number; itemName?: string } {
    const list = parseCounterSteps(c.steps);
    if (list.length === 0) return { delta };
    if (c.stepOrder !== 'any') {
        const p = counterStepProgress(c, (c.todayCount || 0) + (delta < 0 ? delta : 0));
        return { delta, itemName: p && !p.allDone ? p.name! : undefined };
    }
    let i = itemIndex ?? -1;
    if (i < 0 || i >= list.length) {
        if (delta >= 0) { i = list.findIndex(s => (s.done || 0) < s.target); if (i === -1) i = list.length - 1; }
        else { i = -1; for (let k = list.length - 1; k >= 0; k--) if ((list[k]!.done || 0) > 0) { i = k; break; } }
    }
    if (i === -1) return { steps: list, delta: 0 };
    const before = list[i]!.done || 0;
    const after = Math.max(0, Math.round((before + delta) * 10000) / 10000);
    list[i] = { ...list[i]!, done: after };
    if (!list[i]!.done) delete list[i]!.done;
    return { steps: list, delta: after - before, itemName: list[i]!.name };
}

/** After a rollover or reset (todayCount 0), items start the new period at 0 too (any-order counts, best/latest entries). */
export function clearStepsIfReset<T extends StepsHolder>(c: T): T {
    if (!c.steps?.length || (c.todayCount || 0) > 0 || !c.steps.some(s => s.done || s.entries)) return c;
    return { ...c, steps: c.steps.map(({ done: _d, entries: _e, ...s }) => s) };
}

/**
 * New items (and order mode) for an existing counter, keeping today's progress:
 * any -> any carries each item's count by name; in order -> any splits today's total in order; -> in order drops per-item counts.
 * Returns the items and the matching todayCount.
 */
export function rebaseSteps(prev: StepsHolder, nextSteps: unknown, nextOrder: 'any' | undefined, carryUnits = true): { steps: CounterStep[]; todayCount: number } {
    const old = parseCounterSteps(prev.steps);
    const next = parseCounterSteps(nextSteps);
    const names = new Set(next.map(n => n.name.toLowerCase()));
    // An item keeps what it owes (and today's count) when the list is edited: matched by name, or, when the list keeps
    // its length, an item renamed in place keeps its slot's (fixing a dhikr's wording must not wipe what it owes).
    const prior = (name: string, i: number) => old.find(o => o.name.toLowerCase() === name.toLowerCase())
        ?? (old.length === next.length && !names.has(old[i]!.name.toLowerCase()) ? old[i] : undefined);
    // what an item owes, logged this period (best/latest entries) and its past periods (the bar) follow it the same way;
    // so does its own unit (and demo link) when the new text names none (an agent's plain names), unless the caller's text is the
    // whole truth (`carryUnits` false: the counter form shows every unit, so a deleted "[sec]" is meant)
    const list = next.map(({ done: _d, owed: _o, entries: _e, history: _h, ...s }, i) => {
        const p = prior(s.name, i);
        const unit = s.unit || (carryUnits ? p?.unit : undefined);
        const link = s.link || (carryUnits ? p?.link : undefined);
        return { ...s, ...(unit ? { unit } : {}), ...(link ? { link } : {}), ...(p?.owed ? { owed: p.owed } : {}), ...(p?.entries ? { entries: p.entries } : {}), ...(p?.history ? { history: p.history } : {}) } as CounterStep;
    });
    const count = prev.todayCount || 0;
    if (nextOrder !== 'any') return { steps: list, todayCount: count };
    let per: number[];
    if (prev.stepOrder === 'any') {
        per = list.map((s, i) => prior(s.name, i)?.done || 0);
    } else {
        per = splitInOrder(list, count);
    }
    const steps = list.map((s, i) => (per[i] ? { ...s, done: per[i] } : s));
    return { steps, todayCount: per.reduce((a, b) => a + b, 0) };
}

/**
 * A closed period's per-item carry-over (his ask 2026-12-10: a missed SubhanAllah is owed by SubhanAllah, not by the
 * umbrella). `closed` is the counter before rollover, `periods` how many active periods closed (each adds the item's
 * target). Owed = owed + periods x target − done in the closed period, so the umbrella's backlog grows by the same sum.
 */
export function carryStepsOver(closed: Pick<CounterItem, 'steps' | 'stepOrder' | 'todayCount'>, periods: number): CounterStep[] | undefined {
    const list = parseCounterSteps(closed.steps);
    if (list.length === 0) return closed.steps;
    const per = counterStepProgress(closed, closed.todayCount || 0)!.perStep;
    return list.map((s, i) => {
        const owed = round((s.owed || 0) + periods * s.target - (per[i] || 0));
        const { owed: _o, ...rest } = s;
        return owed ? { ...rest, owed } : rest;
    });
}

/**
 * What is owed changed by hand or by a past-day count (`delta` > 0 pays off, < 0 adds). It lands on `itemIndex` when
 * given; a payment otherwise pays the items in list order, an addition goes to the first item.
 */
export function payStepsOwed(steps: CounterStep[] | undefined, delta: number, itemIndex?: number): CounterStep[] | undefined {
    const list = parseCounterSteps(steps);
    if (list.length === 0 || !delta) return steps;
    const set = (i: number, owed: number) => { const { owed: _o, ...rest } = list[i]!; list[i] = owed ? { ...rest, owed: round(owed) } : rest; };
    if (itemIndex !== undefined && itemIndex >= 0 && itemIndex < list.length) { set(itemIndex, (list[itemIndex]!.owed || 0) - delta); return list; }
    if (delta < 0) { set(0, (list[0]!.owed || 0) - delta); return list; }
    let left = delta;
    for (let i = 0; i < list.length && left > 0; i++) {
        const pay = Math.min(left, Math.max(0, list[i]!.owed || 0));
        if (pay) { set(i, (list[i]!.owed || 0) - pay); left -= pay; }
    }
    // shortcut: a payment beyond everything owed runs the first item ahead (negative owed), like the umbrella's backlog.
    if (left > 0) set(0, (list[0]!.owed || 0) - left);
    return list;
}

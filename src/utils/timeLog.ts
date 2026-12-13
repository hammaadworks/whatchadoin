/**
 * Timelog (audit Phase 3.1, his rules 2026-12-07): one shared list `state.timeLogs` of deliberate time entries, for
 * billing and for AI. Minutes are always derived from start/end (never stored). Ranges ("doomscrolled 12-12:30") are
 * time entries; counts are counters. A habit-linked entry's minutes are reported with that habit, never added on top
 * of its progress. Pure and node-safe: the app, the in-app assistant and the MCP all call these.
 */
import { todayYmd, weekStartOf, ymdLocal } from './localDate.ts';

export interface TimeEntry {
    id: string;
    date: string;            // YYYY-MM-DD (the day it started)
    start: string;           // HH:MM, 24 h
    end: string;             // HH:MM, 24 h
    overnight?: boolean;     // end is on the next day
    note?: string;
    habitId?: string;
    goalId?: string;
    counterId?: string;      // a minutes counter this range counts toward (shown there, never counted twice)
    client?: string;
    project?: string;
    billable?: boolean;      // absent = not billable
    rate?: number;           // per hour, in the app currency
    isPublic?: boolean;      // absent = private
    createdAt?: number;
}

/** Fields a caller (form, assistant, MCP) may set. Times accept '9:30', '09:30', '9:30 AM'. */
export type TimeEntryInput = Partial<Omit<TimeEntry, 'id' | 'createdAt'>>;

export interface TimeCtx {
    today?: string;
    newId?: () => string;
    /** to link a range to a minutes counter by name (e.g. "Doomscroll") */
    counters?: ReadonlyArray<{ id: string; name?: string; unit?: string }>;
}

export interface TimeResult {
    ok?: true;
    error?: string;
    /** the same entry already existed: nothing added */
    deduped?: true;
    list?: TimeEntry[];
    entry?: TimeEntry;
    warnings?: string[];
}

const END_BEFORE_START = 'End is before start. Add overnight: true for a range past midnight.';
const LONG_MINUTES = 8 * 60;

/** '9:30 AM' / '21:05' / '9' → 'HH:MM', or null when it is not a clock time. */
export function parseClock(v: unknown): string | null {
    const m = String(v ?? '').trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
    if (!m) return null;
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (m[3]) {
        if (h < 1 || h > 12) return null;
        h = (h % 12) + (m[3] === 'pm' ? 12 : 0);
    }
    if (h > 23 || min > 59) return null;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export function minutesOf(e: Pick<TimeEntry, 'start' | 'end' | 'overnight'>): number {
    const d = toMin(e.end) - toMin(e.start);
    return e.overnight ? d + 1440 : d;
}

/** Minutes from midnight of `e.date` that the entry covers, for overlap checks. */
const spanOf = (e: TimeEntry) => [toMin(e.start), toMin(e.start) + minutesOf(e)] as const;

/** The entry built from `input` over `base`, or the reason it is refused. Optional fields that are off get no key. */
function build(base: Partial<TimeEntry>, input: TimeEntryInput, ctx: TimeCtx): { entry?: TimeEntry; error?: string } {
    const merged: Record<string, unknown> = { ...base, ...input };
    const date = String(merged.date ?? ctx.today ?? todayYmd());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: `Date must be YYYY-MM-DD (got "${date}").` };
    const start = parseClock(merged.start);
    if (!start) return { error: `Start must be a time like 09:30 or 9:30 AM (got "${merged.start ?? ''}").` };
    const end = parseClock(merged.end);
    if (!end) return { error: `End must be a time like 10:15 or 10:15 AM (got "${merged.end ?? ''}").` };
    const overnight = !!merged.overnight;
    if (!overnight && toMin(end) <= toMin(start)) return { error: END_BEFORE_START };
    const rate = merged.rate === undefined || merged.rate === null || merged.rate === '' ? undefined : Number(merged.rate);
    if (rate !== undefined && !(rate > 0)) return { error: 'Rate must be a positive number per hour.' };

    const text = (k: string) => { const v = String(merged[k] ?? '').trim(); return v ? { [k]: v } : {}; };
    const entry: TimeEntry = {
        id: String(merged.id ?? ''),
        date, start, end,
        ...(overnight ? { overnight: true } : {}),
        ...text('note'), ...text('habitId'), ...text('goalId'), ...text('counterId'), ...text('client'), ...text('project'),
        ...(merged.billable ? { billable: true } : {}),
        ...(rate !== undefined ? { rate } : {}),
        ...(merged.isPublic ? { isPublic: true } : {}),
        ...(typeof merged.createdAt === 'number' ? { createdAt: merged.createdAt } : {})
    };
    if (!entry.counterId && entry.note && ctx.counters) {
        const note = entry.note.toLowerCase();
        const c = ctx.counters.find((x) => /^min/i.test(x.unit ?? '') && x.name && note.includes(x.name.toLowerCase().slice(0, 5)));
        if (c) entry.counterId = c.id;
    }
    return { entry };
}

function warningsFor(entry: TimeEntry, others: TimeEntry[]): string[] {
    const w: string[] = [];
    if (minutesOf(entry) > LONG_MINUTES) w.push(`This entry is over 8 h (${Math.round(minutesOf(entry) / 6) / 10} h). Check the times.`);
    const [a, b] = spanOf(entry);
    const hit = others.find((o) => o.date === entry.date && o.id !== entry.id && spanOf(o)[0] < b && a < spanOf(o)[1]);
    if (hit) w.push(`It overlaps ${hit.start}–${hit.end}${hit.note ? ` (${hit.note})` : ''} on ${hit.date}.`);
    return w;
}

const sameEntry = (x: TimeEntry, y: TimeEntry) => x.date === y.date && x.start === y.start && x.end === y.end &&
    (x.habitId ?? '') === (y.habitId ?? '') && (x.note ?? '').toLowerCase() === (y.note ?? '').toLowerCase();

export function addTimeEntry(list: TimeEntry[], input: TimeEntryInput, ctx: TimeCtx = {}): TimeResult {
    const { entry, error } = build({}, input, ctx);
    if (!entry) return { error };
    const twin = list.find((x) => sameEntry(x, entry));
    if (twin) return { ok: true, deduped: true, list, entry: twin, warnings: [] };
    entry.id = ctx.newId ? ctx.newId() : `tl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    return { ok: true, list: [...list, entry], entry, warnings: warningsFor(entry, list) };
}

export function editTimeEntry(list: TimeEntry[], id: string, patch: TimeEntryInput, ctx: TimeCtx = {}): TimeResult {
    const old = list.find((x) => x.id === id);
    if (!old) return { error: `No time entry with id "${id}".` };
    const { entry, error } = build(old, patch, ctx);
    if (!entry) return { error };
    return { ok: true, list: list.map((x) => (x.id === id ? entry : x)), entry, warnings: warningsFor(entry, list) };
}

export function deleteTimeEntry(list: TimeEntry[], id: string): TimeResult {
    if (!list.some((x) => x.id === id)) return { error: `No time entry with id "${id}".` };
    return { ok: true, list: list.filter((x) => x.id !== id) };
}

export interface TimeQuery { from?: string; to?: string; client?: string; billable?: boolean; habitId?: string; publicOnly?: boolean }

/** What read_timelogs and the Timelog tab show: entries with minutes, totals, and money only where a rate is set. */
export function summarizeTime(list: TimeEntry[], q: TimeQuery = {}) {
    const from = q.from ?? '0000-00-00';
    const to = q.to ?? '9999-99-99';
    const entries = list
        .filter((e) => e.date >= from && e.date <= to)
        .filter((e) => !q.client || (e.client ?? '').toLowerCase() === q.client.toLowerCase())
        .filter((e) => q.billable === undefined || !!e.billable === q.billable)
        .filter((e) => !q.habitId || e.habitId === q.habitId)
        .filter((e) => !q.publicOnly || e.isPublic)
        .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
        .map((e) => ({ ...e, minutes: minutesOf(e) }));
    const add = (m: Record<string, number>, k: string, v: number) => { m[k] = (m[k] ?? 0) + v; };
    const byClient: Record<string, number> = {};
    const byDay: Record<string, number> = {};
    const byWeek: Record<string, number> = {};
    let billableMinutes = 0, unpricedBillableMinutes = 0, amount = 0;
    for (const e of entries) {
        add(byDay, e.date, e.minutes);
        add(byWeek, weekStartOf(e.date), e.minutes); // keyed by the week's start day (D114)
        if (e.client) add(byClient, e.client, e.minutes);
        if (!e.billable) continue;
        billableMinutes += e.minutes;
        if (e.rate) amount += (e.minutes / 60) * e.rate;
        else unpricedBillableMinutes += e.minutes;
    }
    return {
        from: q.from, to: q.to,
        totalMinutes: entries.reduce((s, e) => s + e.minutes, 0),
        byClient, byDay, byWeek,
        billableMinutes, unpricedBillableMinutes,
        amount: Math.round(amount * 100) / 100,
        entries,
        ...(entries.length ? {} : { message: `No time entries between ${q.from ?? 'the start'} and ${q.to ?? 'today'}. That means nothing was logged, not that nothing was done.` })
    };
}

/** The Timelog tab's CSV export (one row per entry; minutes and amount derived). `nameOf` names a linked habit or goal. */
export function timeEntriesCsv(list: TimeEntry[], nameOf: (id: string) => string | undefined = () => undefined): string {
    const cell = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = list.map((e) => {
        const m = minutesOf(e);
        const amt = e.billable && e.rate ? Math.round((m / 60) * e.rate * 100) / 100 : '';
        const linked = e.habitId || e.goalId;
        return [e.date, e.start, e.end, m, linked ? nameOf(linked) : '', e.client, e.project, e.billable ? 'yes' : 'no', e.rate ?? '', amt, e.note].map(cell).join(',');
    });
    return ['date,start,end,minutes,habit,client,project,billable,rate,amount,note', ...rows].join('\n');
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** The range of `minutes` that ends at `end` (local time), started the day before when it crosses midnight. */
export function rangeEndingAt(end: Date, minutes: number): Pick<TimeEntry, 'date' | 'start' | 'end' | 'overnight'> {
    const start = new Date(end.getTime() - minutes * 60_000);
    const date = ymdLocal(start);
    return { date, start: hhmm(start), end: hhmm(end), ...(date !== ymdLocal(end) ? { overnight: true } : {}) };
}

/** A range on the clock of `day` (YYYY-MM-DD): start and end in minutes since midnight; an end at/after 24:00 rolls over. */
export function rangeAt(day: string, startMin: number, endMin: number): Pick<TimeEntry, 'date' | 'start' | 'end' | 'overnight'> {
    const fmt = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    return { date: day, start: fmt(startMin), end: fmt(endMin), ...(endMin >= 24 * 60 ? { overnight: true } : {}) };
}

/**
 * D102: when the one-tap "Log" puts a session. Inside the habit's slot or up to `graceMin` after it (the island's
 * Missed window), or with no slot today: the minutes end now. Later than that: the planned slot (push-ups 7:30-8:00
 * ticked at 4 pm → 7:30-8:00), so a late tick does not invent an afternoon session.
 */
export function guessRange(now: Date, minutes: number, slot: { start: number; end: number } | null, graceMin: number) {
    const nowMin = now.getHours() * 60 + now.getMinutes();
    if (!slot || nowMin <= slot.end + graceMin || slot.start + minutes > nowMin) return rangeEndingAt(now, minutes);
    return rangeAt(ymdLocal(now), slot.start, slot.start + minutes);
}

/**
 * The ✎ box after a tick (D101): "10" / "10m" / "1h30" = minutes ending now; "7:30-8", "7:30-8:15", "7:30 20m" = a range
 * today. A bare hour reads as the latest such time not after now ("7:30" at 4 pm = 7:30 am; at 9 pm = 7:30 pm);
 * "am"/"pm" or a 24 h hour (13-23) is taken as written. null = not understood, or a session ending in the future.
 */
export function parseQuickTime(text: string, now: Date): Pick<TimeEntry, 'date' | 'start' | 'end' | 'overnight'> | null {
    const t = text.trim().toLowerCase().replace(/\s+/g, ' ');
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const dur = (x: string) => { const m = x.match(/^(?:(\d{1,2})\s*h)?\s*(?:(\d{1,3})\s*m?)?$/); if (!m || (!m[1] && !m[2])) return 0; return (Number(m[1] || 0) * 60) + Number(m[2] || 0); };
    const clock = (x: string, notAfter: number): number | null => {
        const m = x.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
        if (!m) return null;
        let h = Number(m[1]); const min = Number(m[2] || 0);
        if (h > 23 || min > 59) return null;
        if (m[3]) { if (h > 12 || h === 0) return null; h = (h % 12) + (m[3] === 'pm' ? 12 : 0); return h * 60 + min; }
        if (h >= 13 || h === 0) return h * 60 + min;
        const pm = (h % 12 + 12) * 60 + min, am = (h % 12) * 60 + min;
        return pm <= notAfter ? pm : am;
    };
    const plain = dur(t);
    if (plain > 0 && !/[:-]/.test(t) && !/(am|pm)/.test(t) && (/[hm]/.test(t) || /^\d{1,3}$/.test(t))) {
        return plain < 24 * 60 ? rangeEndingAt(now, plain) : null;
    }
    const range = t.match(/^(.+?)\s*(?:-|–|to)\s*(.+)$/);
    if (range) {
        const end = clock(range[2]!.trim(), nowMin);
        if (end === null) return null;
        const start = clock(range[1]!.trim(), end);
        if (start === null || start >= end || end > nowMin) return null; // never a session in the future
        return rangeAt(ymdLocal(now), start, end);
    }
    const sd = t.match(/^(\S+(?: ?(?:am|pm))?) (.+)$/);
    if (sd) {
        const minutes = dur(sd[2]!.trim());
        if (!minutes) return null;
        const start = clock(sd[1]!.trim(), Math.max(0, nowMin - minutes));
        if (start === null || start + minutes > nowMin) return null;
        return rangeAt(ymdLocal(now), start, start + minutes);
    }
    return null;
}

/** Minutes of the ranges linked to a minutes counter between two dates (shown on the counter, never added to its count). */
export function linkedMinutes(list: TimeEntry[], counterId: string, from: string, to: string): number {
    return list.filter((e) => e.counterId === counterId && e.date >= from && e.date <= to).reduce((t, e) => t + minutesOf(e), 0);
}

/** Old files kept `routine.timeLogs[date] = [{id, startTime, endTime, desc, tagGoalId}]` per routine; one shared list now. */
export function migrateRoutineTimeLogs(routines: ReadonlyArray<{ timeLogs?: unknown }>): TimeEntry[] {
    const out: TimeEntry[] = [];
    for (const r of routines) {
        if (!r.timeLogs || typeof r.timeLogs !== 'object') continue;
        for (const [date, logs] of Object.entries(r.timeLogs as Record<string, any[]>)) {
            for (const l of Array.isArray(logs) ? logs : []) {
                const start = parseClock(l?.startTime), end = parseClock(l?.endTime);
                if (!start || !end || out.some((x) => x.id === l.id)) continue;
                const note = String(l.desc ?? '').trim(), goalId = String(l.tagGoalId ?? '').trim();
                out.push({
                    id: String(l.id), date, start, end,
                    ...(toMin(end) <= toMin(start) ? { overnight: true } : {}),
                    ...(note ? { note } : {}), ...(goalId ? { goalId } : {})
                });
            }
        }
    }
    return out;
}

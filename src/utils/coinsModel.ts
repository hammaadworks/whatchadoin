// One source of truth for Coins numbers (D77). The app, the in-app assistant and the MCP all read
// money through this file, so a chart, a signal and an AI answer can never disagree.
// Storage stays a flat list of rows {id, year, month, amount, source, notes}; everything here is computed.
import type {CoinsEntry} from '../types/coins';

export const NO_EARNINGS = 'No earnings';
export const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Every spelling of "nothing earned" seen in real data or older app versions.
const ZERO_ALIASES = new Set(['no earnings', 'broke', 'broke / nil', 'broke/nil', 'nil', 'none', 'no income']);

export function isNoEarningsSource(source: unknown): boolean {
    return ZERO_ALIASES.has(String(source ?? '').trim().toLowerCase());
}

/** Shown name for a source: every zero alias reads as one label. */
export function sourceLabel(source: unknown): string {
    return isNoEarningsSource(source) ? NO_EARNINGS : String(source ?? '').trim() || 'Other';
}

export function monthKey(year: number, month: number): string {
    return `${year}-${String(month).padStart(2, '0')}`;
}

export function monthLabel(year: number, month: number): string {
    return `${MONTH_NAMES[month - 1] ?? '?'} ${year}`;
}

const idx = (y: number, m: number) => y * 12 + (m - 1);
const fromIdx = (i: number) => ({year: Math.floor(i / 12), month: (i % 12) + 1});

/** A row is usable only with a whole year, a month 1-12 and a finite amount; anything else is ignored, never shown as money. */
export function isValidEntry(e: unknown): e is CoinsEntry {
    const x = e as CoinsEntry;
    return !!x && Number.isInteger(x.year) && Number.isInteger(x.month) && x.month >= 1 && x.month <= 12
        && Number.isFinite(Number(x.amount));
}

export type MonthStatus = 'paid' | 'zero' | 'missing' | 'open' | 'future';

export interface MonthCell {
    key: string;
    year: number;
    month: number;
    total: number;
    status: MonthStatus;
    entries: CoinsEntry[];
    /** source label → amount, paid sources only */
    sources: Record<string, number>;
    notes: string[];
}

export interface NowParts { year: number; month: number; day: number; daysInMonth: number }

export function nowParts(d: Date = new Date()): NowParts {
    return {
        year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(),
        daysInMonth: new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
    };
}

/**
 * Every month from the first recorded month (or `start`) to the later of this month and the last recorded month.
 * Status: paid (> 0), zero (logged, nothing earned), missing (past, never logged), open (this month, not logged yet), future.
 */
export function buildMonths(entries: CoinsEntry[], now: NowParts, start?: { year: number; month: number }): MonthCell[] {
    const valid = entries.filter(isValidEntry);
    const byKey = new Map<string, CoinsEntry[]>();
    let first = start ? idx(start.year, start.month) : Infinity;
    let last = idx(now.year, now.month);
    for (const e of valid) {
        const k = monthKey(e.year, e.month);
        (byKey.get(k) ?? byKey.set(k, []).get(k)!).push(e);
        first = Math.min(first, idx(e.year, e.month));
        last = Math.max(last, idx(e.year, e.month));
    }
    if (!Number.isFinite(first)) first = idx(now.year, now.month);
    const nowI = idx(now.year, now.month);
    const cells: MonthCell[] = [];
    for (let i = first; i <= last; i++) {
        const {year, month} = fromIdx(i);
        const key = monthKey(year, month);
        const list = byKey.get(key) ?? [];
        const total = list.reduce((s, e) => s + Number(e.amount), 0);
        const sources: Record<string, number> = {};
        for (const e of list) if (Number(e.amount) !== 0) sources[sourceLabel(e.source)] = (sources[sourceLabel(e.source)] ?? 0) + Number(e.amount);
        const notes = list.map(e => String(e.notes ?? '').trim()).filter(Boolean);
        const status: MonthStatus = list.length > 0 ? (total > 0 ? 'paid' : 'zero') : i > nowI ? 'future' : i === nowI ? 'open' : 'missing';
        cells.push({key, year, month, total, status, entries: list, sources, notes});
    }
    return cells;
}

export interface MonthRange { from: string; to: string; count: number; startYear: number; startMonth: number; endYear: number; endMonth: number }

export function missingRanges(cells: MonthCell[]): MonthRange[] {
    const out: MonthRange[] = [];
    let cur: MonthRange | null = null;
    for (const c of cells) {
        if (c.status === 'missing') {
            if (cur) {
                cur.to = c.key; cur.endYear = c.year; cur.endMonth = c.month; cur.count++;
            } else {
                cur = {from: c.key, to: c.key, count: 1, startYear: c.year, startMonth: c.month, endYear: c.year, endMonth: c.month};
            }
        } else if (cur) {
            out.push(cur);
            cur = null;
        }
    }
    if (cur) out.push(cur);
    return out;
}

function sum(cells: MonthCell[]) {
    return cells.reduce((s, c) => s + c.total, 0);
}

export interface CoinsAnalysis {
    asOf: string;
    range: { from: string; to: string };
    totals: {
        lifetime: number; monthsTracked: number; paidMonths: number; zeroMonths: number; missingMonths: number;
        avgPerMonth: number; avgPerPaidMonth: number;
    };
    thisMonth: { month: string; earned: number; targetPerMonth: number; left: number; daysLeft: number; logged: boolean };
    thisYear: {
        year: number; earned: number; targetPerMonth: number; target: number; pct: number;
        monthsLeft: number; neededPerMonth: number;
    };
    last12: { from: string; to: string; total: number; avg: number; paidMonths: number; prevTotal: number; changePct: number | null };
    last3: { total: number; avg: number };
    streaks: { currentPaid: number; longestPaid: number; currentZero: number };
    best: { month: string; total: number } | null;
    lowestPaid: { month: string; total: number } | null;
    byYear: Array<{ year: number; earned: number; paidMonths: number; zeroMonths: number; missingMonths: number; targetPerMonth: number; target: number; pct: number | null }>;
    bySource: Array<{ source: string; total: number; months: number; first: string; last: string; pct: number }>;
    missing: Array<{ from: string; to: string; count: number }>;
    /** Compact monthly series, oldest first: [month, total, status, {source: amount}?, notes?] */
    months: Array<{ m: string; total: number; status: MonthStatus; sources?: Record<string, number>; notes?: string }>;
}

/** Analysis-ready view of the ledger (for the UI, the assistant and the MCP). Complete months only feed the "last N" numbers. */
export function analyseCoins(entries: CoinsEntry[], targets: Record<string, number>, now: NowParts = nowParts()): CoinsAnalysis {
    const cells = buildMonths(entries, now);
    const nowI = idx(now.year, now.month);
    const past = cells.filter(c => idx(c.year, c.month) <= nowI);
    const complete = cells.filter(c => idx(c.year, c.month) < nowI); // months that are over

    const paid = cells.filter(c => c.status === 'paid');
    const zero = cells.filter(c => c.status === 'zero');
    const missing = cells.filter(c => c.status === 'missing');
    const lifetime = sum(cells);
    const tracked = past.length;

    // Streaks run over finished months plus this month if it is already logged.
    const thisCell = cells.find(c => c.year === now.year && c.month === now.month);
    const streakCells = thisCell && thisCell.status !== 'open' ? past : complete;
    let currentPaid = 0, currentZero = 0, longestPaid = 0, run = 0;
    for (const c of streakCells) {
        run = c.status === 'paid' ? run + 1 : 0;
        longestPaid = Math.max(longestPaid, run);
    }
    for (let i = streakCells.length - 1; i >= 0 && streakCells[i]!.status === 'paid'; i--) currentPaid++;
    for (let i = streakCells.length - 1; i >= 0 && streakCells[i]!.status === 'zero'; i--) currentZero++;

    const last12Cells = complete.slice(-12);
    const prev12Cells = complete.slice(-24, -12);
    const last12Total = sum(last12Cells);
    const prev12Total = sum(prev12Cells);
    const last3Cells = complete.slice(-3);

    const best = paid.reduce<MonthCell | null>((a, c) => (!a || c.total > a.total ? c : a), null);
    const lowest = paid.reduce<MonthCell | null>((a, c) => (!a || c.total < a.total ? c : a), null);

    const targetPerMonth = Number(targets[String(now.year)] || 0);
    const yearEarned = sum(cells.filter(c => c.year === now.year));
    const yearTarget = targetPerMonth * 12;
    const monthsLeft = 12 - now.month + 1; // this month counts: it is not over
    const thisMonthEarned = thisCell?.total ?? 0;

    const years = [...new Set(cells.map(c => c.year))].sort((a, b) => a - b);
    const byYear = years.map(year => {
        const ys = cells.filter(c => c.year === year);
        const earned = sum(ys);
        const tpm = Number(targets[String(year)] || 0);
        return {
            year, earned,
            paidMonths: ys.filter(c => c.status === 'paid').length,
            zeroMonths: ys.filter(c => c.status === 'zero').length,
            missingMonths: ys.filter(c => c.status === 'missing').length,
            targetPerMonth: tpm, target: tpm * 12,
            pct: tpm > 0 ? Math.round((earned / (tpm * 12)) * 1000) / 10 : null
        };
    });

    const src = new Map<string, { total: number; months: Set<string>; first: string; last: string }>();
    for (const c of paid) {
        for (const [name, amount] of Object.entries(c.sources)) {
            const s = src.get(name) ?? {total: 0, months: new Set<string>(), first: c.key, last: c.key};
            s.total += amount;
            s.months.add(c.key);
            s.last = c.key;
            src.set(name, s);
        }
    }
    const bySource = [...src.entries()]
        .map(([source, s]) => ({source, total: s.total, months: s.months.size, first: s.first, last: s.last, pct: lifetime > 0 ? Math.round((s.total / lifetime) * 1000) / 10 : 0}))
        .sort((a, b) => b.total - a.total);

    return {
        asOf: monthKey(now.year, now.month) + '-' + String(now.day).padStart(2, '0'),
        range: {from: cells[0]?.key ?? '', to: cells[cells.length - 1]?.key ?? ''},
        totals: {
            lifetime, monthsTracked: tracked, paidMonths: paid.length, zeroMonths: zero.length, missingMonths: missing.length,
            avgPerMonth: tracked > 0 ? Math.round(lifetime / tracked) : 0,
            avgPerPaidMonth: paid.length > 0 ? Math.round(lifetime / paid.length) : 0
        },
        thisMonth: {
            month: monthKey(now.year, now.month), earned: thisMonthEarned, targetPerMonth,
            left: Math.max(0, targetPerMonth - thisMonthEarned), daysLeft: now.daysInMonth - now.day + 1,
            logged: !!thisCell && thisCell.status !== 'open'
        },
        thisYear: {
            year: now.year, earned: yearEarned, targetPerMonth, target: yearTarget,
            pct: yearTarget > 0 ? Math.round((yearEarned / yearTarget) * 1000) / 10 : 0,
            monthsLeft, neededPerMonth: yearTarget > 0 ? Math.max(0, Math.ceil((yearTarget - yearEarned) / monthsLeft)) : 0
        },
        last12: {
            from: last12Cells[0]?.key ?? '', to: last12Cells[last12Cells.length - 1]?.key ?? '',
            total: last12Total, avg: last12Cells.length ? Math.round(last12Total / last12Cells.length) : 0,
            paidMonths: last12Cells.filter(c => c.status === 'paid').length,
            prevTotal: prev12Total,
            changePct: prev12Cells.length === 12 && prev12Total > 0 ? Math.round(((last12Total - prev12Total) / prev12Total) * 100) : null
        },
        last3: {total: sum(last3Cells), avg: last3Cells.length ? Math.round(sum(last3Cells) / last3Cells.length) : 0},
        streaks: {currentPaid, longestPaid, currentZero},
        best: best ? {month: best.key, total: best.total} : null,
        lowestPaid: lowest ? {month: lowest.key, total: lowest.total} : null,
        byYear,
        bySource,
        missing: missingRanges(cells).map(r => ({from: r.from, to: r.to, count: r.count})),
        months: past.map(c => ({
            m: c.key, total: c.total, status: c.status,
            ...(Object.keys(c.sources).length > 1 || (Object.keys(c.sources).length === 1 && c.status === 'paid') ? {sources: c.sources} : {}),
            ...(c.notes.length ? {notes: c.notes.join(' · ')} : {})
        }))
    };
}

export type SignalTone = 'good' | 'neutral' | 'care';
export interface CoinsSignal { id: string; tone: SignalTone; title: string; desc: string }

/** Plain-word signals, at most 4, most useful first. A hard month is acknowledged with one next step, never scolded. */
export function coinsSignals(a: CoinsAnalysis, fmt: (n: number) => string): CoinsSignal[] {
    const out: CoinsSignal[] = [];
    const lbl = (k: string) => {
        const [y, m] = k.split('-').map(Number);
        return monthLabel(y!, m!);
    };

    if (a.totals.missingMonths > 0) {
        const r = a.missing[0]!;
        out.push({
            id: 'missing', tone: 'care',
            title: `${a.totals.missingMonths} month${a.totals.missingMonths === 1 ? '' : 's'} not logged yet`,
            desc: `Starting ${lbl(r.from)}. Mark them ₹0 or fill them in, so every number below is true.`
        });
    }

    if (a.thisYear.target > 0) {
        if (a.thisYear.earned >= a.thisYear.target) {
            out.push({id: 'year', tone: 'good', title: `${a.thisYear.year} target reached`, desc: `${fmt(a.thisYear.earned)} earned of ${fmt(a.thisYear.target)}.`});
        } else {
            out.push({
                id: 'year', tone: a.thisYear.pct >= 50 ? 'neutral' : 'care',
                title: `${a.thisYear.year}: ${fmt(a.thisYear.earned)} of ${fmt(a.thisYear.target)} (${a.thisYear.pct}%)`,
                desc: `${fmt(a.thisYear.neededPerMonth)} a month for the ${a.thisYear.monthsLeft} month${a.thisYear.monthsLeft === 1 ? '' : 's'} left reaches it.`
            });
        }
    }

    if (a.streaks.currentPaid > 0) {
        out.push({
            id: 'streak', tone: 'good', title: `${a.streaks.currentPaid} paid month${a.streaks.currentPaid === 1 ? '' : 's'} in a row`,
            desc: `Your best run is ${a.streaks.longestPaid} months.`
        });
    } else if (a.totals.paidMonths > 0) {
        out.push({
            id: 'streak', tone: 'neutral', title: 'The next paid month starts a new run',
            desc: `Your best run is ${a.streaks.longestPaid} paid months in a row.${a.streaks.currentZero > 1 ? ` The last ${a.streaks.currentZero} months were ₹0, logged honestly.` : ''}`
        });
    }

    if (a.last12.changePct !== null) {
        const up = a.last12.changePct >= 0;
        out.push({
            id: 'trend', tone: up ? 'good' : 'neutral',
            title: `Last 12 months: ${fmt(a.last12.total)} (${up ? '+' : ''}${a.last12.changePct}%)`,
            desc: `Against ${fmt(a.last12.prevTotal)} in the 12 months before. ${a.last12.paidMonths} of the last 12 months were paid.`
        });
    } else if (a.last12.total > 0) {
        out.push({id: 'trend', tone: 'neutral', title: `Last 12 months: ${fmt(a.last12.total)}`, desc: `${a.last12.paidMonths} of them were paid, about ${fmt(a.last12.avg)} a month.`});
    }

    const top = a.bySource[0];
    if (top && top.pct >= 70 && a.bySource.length > 0) {
        out.push({id: 'source', tone: 'neutral', title: `${Math.round(top.pct)}% came from ${top.source}`, desc: `A second source would make the quiet months easier.`});
    }
    return out.slice(0, 4);
}

/**
 * One-time migration (run on his file 2026-12-07, backup in ~/backups/whatchadoin). Kept for importing an old backup.
 * Tidy ₹0 rows without losing anything that carries meaning (D77):
 * - every "nothing earned" spelling becomes NO_EARNINGS;
 * - a month that only has ₹0 rows keeps ONE row with all its notes;
 * - a month with paid rows drops ₹0 rows that carry no note (they say nothing the paid row does not).
 * Paid rows and any extra fields are never touched. Returns what changed so the caller can report it.
 */
export function tidyCoinsEntries(entries: CoinsEntry[]): { entries: CoinsEntry[]; removed: CoinsEntry[]; renamed: number } {
    const byKey = new Map<string, CoinsEntry[]>();
    const order: string[] = [];
    const out: CoinsEntry[] = [];
    for (const e of entries) {
        if (!isValidEntry(e)) {
            out.push(e); // never silently drop something we do not understand
            continue;
        }
        const k = monthKey(e.year, e.month);
        if (!byKey.has(k)) {
            byKey.set(k, []);
            order.push(k);
        }
        byKey.get(k)!.push(e);
    }
    const removed: CoinsEntry[] = [];
    let renamed = 0;
    for (const k of order) {
        const list = byKey.get(k)!;
        const zeros = list.filter(e => Number(e.amount) === 0);
        const paidRows = list.filter(e => Number(e.amount) !== 0);
        if (paidRows.length > 0) {
            out.push(...paidRows);
            for (const z of zeros) {
                if (String(z.notes ?? '').trim()) {
                    if (isNoEarningsSource(z.source) && z.source !== NO_EARNINGS) renamed++;
                    out.push(isNoEarningsSource(z.source) ? {...z, source: NO_EARNINGS} : z);
                } else removed.push(z);
            }
            continue;
        }
        const keep = zeros[0]!;
        // A source name on a ₹0 row says nothing (his call 2026-12-07), so only real notes are kept.
        const notes = [...new Set(zeros.map(z => String(z.notes ?? '').trim()).filter(Boolean))];
        const merged: CoinsEntry = {...keep, source: NO_EARNINGS, amount: 0, notes: notes.join(' · ')};
        if (keep.source !== NO_EARNINGS || (keep.notes ?? '') !== merged.notes) renamed++;
        out.push(merged);
        removed.push(...zeros.slice(1));
    }
    return {entries: out, removed, renamed};
}

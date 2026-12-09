// Coins month grid + month sheet (D76). The grid shows every month at a glance; tapping one opens a sheet
// that edits that month's rows in place. Missing months are one tap to mark ₹0.
import {useEffect, useMemo, useState} from 'react';
import {ChevronDown, ChevronLeft, ChevronRight, Plus, Trash2, CircleSlash} from 'lucide-react';
import BaseModal from '../BaseModal';
import CurrencyAmountInput from '../CurrencyAmountInput';
import {PublicSwitch} from '../PublicSwitch';
import type {CoinsEntry} from '../../types/coins';
import {
    MONTH_NAMES, NO_EARNINGS, type MonthCell, type MonthRange, isNoEarningsSource, monthKey, monthLabel, sourceLabel
} from '../../utils/coinsModel';

type Fmt = (n: number) => string;

export function compactMoney(n: number, symbol: string): string {
    if (Math.abs(n) < 1000) return `${symbol}${n}`;
    return symbol + new Intl.NumberFormat(symbol === '₹' ? 'en-IN' : 'en', {notation: 'compact', maximumFractionDigits: 1}).format(n);
}

const newId = (i = 0) => `${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 6)}`;

/* ---------------- missing months banner ---------------- */

export function MissingBanner({ranges, onMarkZero, onFill}: {
    ranges: MonthRange[]; onMarkZero: () => void; onFill: (r: MonthRange) => void;
}) {
    const count = ranges.reduce((s, r) => s + r.count, 0);
    if (count === 0) return null;
    const first = ranges[0]!;
    const span = (r: MonthRange) => r.count === 1 ? monthLabel(r.startYear, r.startMonth)
        : `${MONTH_NAMES[r.startMonth - 1]} ${r.startYear} – ${MONTH_NAMES[r.endMonth - 1]} ${r.endYear}`;
    return (
        <section className="coins-missing" aria-label="Months not logged">
            <div className="coins-missing-text">
                <strong>{count} month{count === 1 ? '' : 's'} not logged</strong>
                <span>{ranges.slice(0, 3).map(span).join(', ')}{ranges.length > 3 ? ` and ${ranges.length - 3} more` : ''}</span>
            </div>
            <div className="coins-missing-actions">
                <button type="button" className="coins-btn" onClick={onMarkZero}>
                    <CircleSlash size={16}/> Mark {count === 1 ? 'it' : 'all'} ₹0
                </button>
                <button type="button" className="coins-btn coins-btn-primary" onClick={() => onFill(first)}>
                    Fill in
                </button>
            </div>
        </section>
    );
}

/* ---------------- month grid ---------------- */

export function MonthGrid({cells, symbol, fmt, onOpen, nowYear}: {
    cells: MonthCell[]; symbol: string; fmt: Fmt; onOpen: (c: MonthCell) => void; nowYear: number;
}) {
    const years = useMemo(() => {
        const map = new Map<number, MonthCell[]>();
        for (const c of cells) (map.get(c.year) ?? map.set(c.year, []).get(c.year)!).push(c);
        return [...map.entries()].sort((a, b) => b[0] - a[0]);
    }, [cells]);
    const [open, setOpen] = useState<Set<number>>(() => new Set([nowYear, nowYear - 1]));
    const toggle = (y: number) => setOpen(prev => {
        const next = new Set(prev);
        if (next.has(y)) next.delete(y); else next.add(y);
        return next;
    });

    return (
        <section className="coins-grid" aria-label="Months">
            <div className="coins-grid-legend" aria-hidden="true">
                <span><i className="is-paid"/>Earned</span>
                <span><i className="is-zero"/>₹0 logged</span>
                <span><i className="is-missing"/>Not logged</span>
            </div>
            {years.map(([year, list]) => {
                // pad the year to 12 slots so months line up in columns
                const slots: Array<MonthCell | null> = Array.from({length: 12}, (_, i) => list.find(c => c.month === i + 1) ?? null);
                const total = list.reduce((s, c) => s + c.total, 0);
                const missing = list.filter(c => c.status === 'missing').length;
                const paid = list.filter(c => c.status === 'paid').length;
                const isOpen = open.has(year);
                return (
                    <div className={`coins-year${isOpen ? ' is-open' : ''}`} key={year}>
                        <button type="button" className="coins-year-head" aria-expanded={isOpen} onClick={() => toggle(year)}>
                            <span className="coins-year-name">{year}</span>
                            <span className="coins-year-strip" aria-hidden="true">
                                {slots.map((c, i) => <i key={i} className={c ? `is-${c.status}` : 'is-none'}/>)}
                            </span>
                            <span className="coins-year-total">{fmt(total)}</span>
                            <span className="coins-year-meta">
                                {paid} paid{missing > 0 ? ` · ${missing} missing` : ''}
                            </span>
                            <ChevronDown size={16} className="coins-year-chev"/>
                        </button>
                        {isOpen && (
                            <div className="coins-months" role="list">
                                {slots.map((c, i) => c ? (
                                    <button
                                        key={c.key}
                                        type="button"
                                        role="listitem"
                                        className={`coins-cell is-${c.status}`}
                                        onClick={() => onOpen(c)}
                                        aria-label={`${monthLabel(c.year, c.month)}: ${c.status === 'paid' ? fmt(c.total)
                                            : c.status === 'zero' ? 'nothing earned' : c.status === 'future' ? 'not yet' : 'not logged'}`}
                                        title={c.notes.join(' · ') || undefined}
                                    >
                                        <span className="coins-cell-m">{MONTH_NAMES[i]}</span>
                                        <span className="coins-cell-v">
                                            {c.status === 'paid' ? compactMoney(c.total, symbol)
                                                : c.status === 'zero' ? '₹0'
                                                    : c.status === 'future' ? '' : <Plus size={14}/>}
                                        </span>
                                        {c.notes.length > 0 && <span className="coins-cell-note" aria-hidden="true"/>}
                                    </button>
                                ) : <span key={i} className="coins-cell is-none" aria-hidden="true"/>)}
                            </div>
                        )}
                    </div>
                );
            })}
        </section>
    );
}

/* ---------------- month sheet ---------------- */

interface DraftRow { id?: string; source: string; amount: string; notes: string; isPublic?: boolean }

function toDraft(entries: CoinsEntry[]): DraftRow[] {
    return entries.map(e => ({id: e.id, source: sourceLabel(e.source), amount: String(e.amount ?? ''), notes: String(e.notes ?? ''), isPublic: !!e.isPublic}));
}

export function MonthSheet({cell, entries, cells, recentSources, fmt, onClose, onSave, onNavigate, isPublicView}: {
    /** Public Mode: a new row starts public so it stays in view (D108) */
    isPublicView?: boolean;
    cell: MonthCell;
    entries: CoinsEntry[];
    cells: MonthCell[];
    recentSources: string[];
    fmt: Fmt;
    onClose: () => void;
    /** rows for this month; `alsoFill` = keys of empty months that get the same rows */
    onSave: (year: number, month: number, rows: DraftRow[], alsoFill: string[]) => void;
    onNavigate: (c: MonthCell) => void;
}) {
    const [rows, setRows] = useState<DraftRow[]>(() => toDraft(cell.entries));
    const [fillUntil, setFillUntil] = useState<string>('');
    const [error, setError] = useState('');

    useEffect(() => {
        setRows(cell.entries.length ? toDraft(cell.entries) : []);
        setFillUntil('');
        setError('');
    }, [cell.key, entries]); // eslint-disable-line react-hooks/exhaustive-deps

    const pos = cells.findIndex(c => c.key === cell.key);
    const prev = pos > 0 ? cells[pos - 1] : undefined;
    const next = pos >= 0 && pos < cells.length - 1 ? cells[pos + 1] : undefined;

    // Empty months straight after this one, for "also fill through".
    const followingEmpty = useMemo(() => {
        const out: MonthCell[] = [];
        for (const c of cells.slice(pos + 1)) {
            if (c.status !== 'missing' && c.status !== 'open') break;
            out.push(c);
        }
        return out;
    }, [cells, pos]);
    // Months "Same for the empty months after" will fill on save.
    const fillIdx = followingEmpty.findIndex(c => c.key === fillUntil);
    const alsoFill = fillIdx >= 0 ? followingEmpty.slice(0, fillIdx + 1).map(c => c.key) : [];
    // The next empty month AFTER the ones this save fills (bug 2026-12-07: it used to land on a month just filled).
    const nextMissing = cells.slice(pos + 1).find(c => (c.status === 'missing' || c.status === 'open') && !alsoFill.includes(c.key));

    const isZeroMonth = rows.length === 1 && isNoEarningsSource(rows[0]!.source) && Number(rows[0]!.amount || 0) === 0;
    const total = rows.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
    const dirty = JSON.stringify(rows) !== JSON.stringify(toDraft(cell.entries));

    const setRow = (i: number, patch: Partial<DraftRow>) => setRows(rs => rs.map((r, j) => j === i ? {...r, ...patch} : r));
    const addRow = (source = '') => setRows(rs => [...rs.filter(r => !(isNoEarningsSource(r.source) && !(parseFloat(r.amount) > 0) && !r.notes.trim())), {source, amount: '', notes: '', ...(isPublicView ? {isPublic: true} : {})}]);
    const markZero = () => {
        const keepNote = rows.map(r => r.notes.trim()).filter(Boolean).join(' · ');
        const existing = rows.find(r => isNoEarningsSource(r.source));
        setRows([{id: existing?.id, source: NO_EARNINGS, amount: '0', notes: keepNote}]);
    };

    const save = (then?: MonthCell) => {
        setError('');
        const clean = rows.map(r => ({...r, source: r.source.trim(), amount: r.amount.trim()}));
        const bad = clean.find(r => !r.source || r.amount === '' || isNaN(parseFloat(r.amount)) || parseFloat(r.amount) < 0);
        if (bad) {
            setError(!bad.source ? 'Each row needs a source (who paid you).' : 'Each row needs an amount of 0 or more.');
            return;
        }
        onSave(cell.year, cell.month, clean, alsoFill);
        if (then) onNavigate(then); else onClose();
    };

    const title = (
        <div className="coins-sheet-title">
            <button type="button" className="coins-icon-btn" disabled={!prev} onClick={() => prev && onNavigate(prev)} aria-label="Previous month">
                <ChevronLeft size={18}/>
            </button>
            <span>{monthLabel(cell.year, cell.month)}</span>
            <button type="button" className="coins-icon-btn" disabled={!next} onClick={() => next && onNavigate(next)} aria-label="Next month">
                <ChevronRight size={18}/>
            </button>
        </div>
    );

    return (
        <BaseModal isOpen onClose={onClose} title={title} maxWidth="480px" bodyClassName="coins-sheet">
            <div className="coins-sheet-total">
                <span>Month total</span>
                <strong>{rows.length === 0 ? 'Not logged' : isZeroMonth ? 'Nothing earned' : fmt(total)}</strong>
            </div>

            <button type="button" className={`coins-zero-toggle${isZeroMonth ? ' is-on' : ''}`} aria-pressed={isZeroMonth} onClick={isZeroMonth ? () => setRows([]) : markZero}>
                <CircleSlash size={18}/>
                <span>
                    <strong>Nothing earned this month</strong>
                    <small>{isZeroMonth ? 'Logged as ₹0. Tap again to undo.' : 'Logs ₹0, so this month is not missing.'}</small>
                </span>
            </button>

            {!isZeroMonth && rows.map((r, i) => (
                <div className="coins-row" key={r.id ?? `new-${i}`}>
                    <div className="coins-row-top">
                        <label className="coins-field coins-field-source">
                            <span>Source</span>
                            <input list="coins-sources" value={r.source} placeholder="Who paid you" onChange={e => setRow(i, {source: e.target.value})} autoComplete="off"/>
                        </label>
                        <label className="coins-field coins-field-amount">
                            <span>Amount</span>
                            <CurrencyAmountInput value={r.amount} onChange={v => setRow(i, {amount: v})} showWords={false} autoFocus={!r.id && i === rows.length - 1}/>
                        </label>
                        <button type="button" className="coins-icon-btn coins-row-del" onClick={() => setRows(rs => rs.filter((_, j) => j !== i))} aria-label={`Remove ${r.source || 'row'}`}>
                            <Trash2 size={16}/>
                        </button>
                    </div>
                    <label className="coins-field">
                        <span>Note</span>
                        <input value={r.notes} placeholder="Optional: client, project, what it was for" onChange={e => setRow(i, {notes: e.target.value})}/>
                    </label>
                    <PublicSwitch compact checked={!!r.isPublic} onChange={isPublic => setRow(i, {isPublic})} what="income entry"/>
                </div>
            ))}
            {isZeroMonth && (
                <label className="coins-field">
                    <span>Note</span>
                    <input value={rows[0]!.notes} placeholder="Optional: why (studying, between jobs, building)" onChange={e => setRow(0, {notes: e.target.value})}/>
                </label>
            )}
            <datalist id="coins-sources">{recentSources.map(s => <option key={s} value={s}/>)}</datalist>

            {!isZeroMonth && (
                <div className="coins-add">
                    <button type="button" className="coins-btn" onClick={() => addRow()}><Plus size={16}/> Add income</button>
                    {recentSources.slice(0, 4).map(s => (
                        <button type="button" key={s} className="coins-chip" onClick={() => addRow(s)}>{s}</button>
                    ))}
                </div>
            )}

            {followingEmpty.length > 0 && rows.length > 0 && (
                <label className="coins-field coins-fill">
                    <span>Same for the empty months after this one</span>
                    <select value={fillUntil} onChange={e => setFillUntil(e.target.value)}>
                        <option value="">Only {monthLabel(cell.year, cell.month)}</option>
                        {followingEmpty.map((c, i) => (
                            <option key={c.key} value={c.key}>Through {monthLabel(c.year, c.month)} ({i + 2} months)</option>
                        ))}
                    </select>
                </label>
            )}

            {error && <p className="coins-error" role="alert">{error}</p>}

            <div className="coins-sheet-actions">
                {nextMissing && nextMissing.key !== cell.key && (
                    <button type="button" className="coins-btn" disabled={!dirty && rows.length === 0} onClick={() => save(nextMissing)}>
                        Save, next empty
                    </button>
                )}
                <button type="button" className="coins-btn coins-btn-primary" disabled={!dirty && !fillUntil} onClick={() => save()}>
                    Save
                </button>
            </div>
        </BaseModal>
    );
}

/** The entry with its Public switch: a flag when on, no key when off (entries are private by default). */
function withPublic(row: CoinsEntry, isPublic: boolean | undefined): CoinsEntry {
    const {isPublic: _old, ...rest} = row;
    return isPublic ? {...rest, isPublic: true} : rest;
}

/** Replace one month's rows with the sheet's draft; keeps ids and any extra fields on rows that stay. */
export function applyMonthDraft(all: CoinsEntry[], year: number, month: number, rows: DraftRow[], alsoFill: string[]): CoinsEntry[] {
    const prevById = new Map(all.filter(e => e.year === year && e.month === month).map(e => [e.id, e]));
    const others = all.filter(e => !(e.year === year && e.month === month));
    const mine: CoinsEntry[] = rows.map((r, i) => {
        const base = r.id ? prevById.get(r.id) : undefined;
        const row: CoinsEntry = {...(base ?? {}), id: base?.id ?? newId(i), year, month, amount: parseFloat(r.amount) || 0, source: r.source, notes: r.notes.trim()};
        return withPublic(row, r.isPublic);
    });
    const filled: CoinsEntry[] = [];
    alsoFill.forEach((k, ki) => {
        const [y, m] = k.split('-').map(Number);
        if (all.some(e => e.year === y && e.month === m)) return; // never overwrite a logged month
        rows.forEach((r, i) => filled.push(withPublic({id: newId(100 + ki * 10 + i), year: y!, month: m!, amount: parseFloat(r.amount) || 0, source: r.source, notes: r.notes.trim()}, r.isPublic)));
    });
    return [...others, ...mine, ...filled];
}

/** ₹0 rows for every missing month (never touches logged months). */
export function zeroRowsFor(keys: string[]): CoinsEntry[] {
    return keys.map((k, i) => {
        const [y, m] = k.split('-').map(Number);
        return {id: newId(i), year: y!, month: m!, amount: 0, source: NO_EARNINGS, notes: ''};
    });
}

export {monthKey};

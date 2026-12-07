import {useMemo, useState} from 'react';
import {ChevronRight, Download, Pencil, Plus, Trash2} from 'lucide-react';
import {confirmThen} from '../askConfirm';
import {useTimeLogs} from '../../hooks/useTimeLogs';
import {runTool} from '../../services/sharedTools';
import {useCurrency} from '../../hooks/useCurrency';
import {summarizeTime, timeEntriesCsv, type TimeEntry} from '../../utils/timeLog';
import {todayYmd} from '../../utils/localDate';
import {formatDuration, formatTime12h} from '../../utils';
import {toast} from '../../utils/toast';

/**
 * The Timelog tab (audit Phase 3.1, UX rule 3): one "Log time" button, two fields (what; from–to), billing folded
 * under "Billing" until used. Every write goes through the shared tools (src/tools/timelog.ts), like the MCP.
 */
interface Tag { id?: unknown; name: string; color?: unknown; type?: string }
interface TimelogViewProps {
    timelogDate: string;
    dayLabel: string;
    allGoals: Tag[];
    isPublicView: boolean;
}

type Draft = { id?: string; what: string; start: string; end: string; client: string; billable: boolean; rate: string };
const EMPTY: Draft = {what: '', start: '', end: '', client: '', billable: false, rate: ''};
const hhmmNow = () => new Date().toTimeString().slice(0, 5);

export default function TimelogView({timelogDate, dayLabel, allGoals, isPublicView}: TimelogViewProps) {
    const all = useTimeLogs();
    const {formatCurrency} = useCurrency();
    const [draft, setDraft] = useState<Draft | null>(null);
    const day = useMemo(() => summarizeTime(all, {from: timelogDate, to: timelogDate, publicOnly: isPublicView}), [all, timelogDate, isPublicView]);
    const habits = useMemo(() => allGoals.filter(g => g.type === 'Habit'), [allGoals]);
    const tagOf = (e: TimeEntry) => allGoals.find(g => g.id === (e.habitId || e.goalId));

    const openNew = () => {
        const isToday = timelogDate === todayYmd();
        const lastEnd = day.entries.at(-1)?.end;
        const now = hhmmNow();
        setDraft({...EMPTY, ...(isToday ? {start: lastEnd && lastEnd < now ? lastEnd : '', end: now} : {})});
    };
    const openEdit = (e: TimeEntry) => setDraft({
        id: e.id, what: e.habitId ? (tagOf(e)?.name ?? '') : (e.note ?? ''), start: e.start, end: e.end,
        client: e.client ?? '', billable: !!e.billable, rate: e.rate ? String(e.rate) : ''
    });

    const save = (ev: React.FormEvent) => {
        ev.preventDefault();
        if (!draft) return;
        const what = draft.what.trim();
        const habit = habits.find(h => h.name.toLowerCase() === what.toLowerCase() && typeof h.id === 'string');
        const fields = {
            date: timelogDate, start: draft.start, end: draft.end, overnight: draft.end < draft.start,
            ...(habit ? {habitId: habit.id} : {habitId: '', note: what}),
            client: draft.client, billable: draft.billable, rate: draft.billable ? draft.rate : '',
            ...(!draft.id && isPublicView ? {isPublic: true} : {})
        };
        const out = draft.id ? runTool('edit_timelog', {id: draft.id, ...fields}) : runTool('add_timelog', fields);
        if (!out) return; // refused: the toast says why, the form stays open
        if (out.warnings?.length) toast(out.warnings.join(' '));
        setDraft(null);
    };

    const remove = (e: TimeEntry) => confirmThen({
        title: 'Delete time entry',
        message: `Delete ${formatTime12h(e.start)}–${formatTime12h(e.end)}${e.note ? ` (${e.note})` : ''}?`,
        onConfirm: () => runTool('delete_timelog', {id: e.id})
    });

    const exportCsv = () => {
        const month = timelogDate.slice(0, 7);
        const rows = summarizeTime(all, {from: `${month}-01`, to: `${month}-31`, publicOnly: isPublicView}).entries;
        if (!rows.length) { toast(`Nothing logged in ${month}.`); return; }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([timeEntriesCsv(rows, id => allGoals.find(g => g.id === id)?.name)], {type: 'text/csv'}));
        a.download = `timelog-${month}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
    };

    return (
        <div className="timelog">
            <div className="timelog-head">
                <span className="timelog-day">{dayLabel}</span>
                <button type="button" className="secondary timelog-btn" onClick={exportCsv} title="Download this month as CSV (for invoices)">
                    <Download size={14}/> CSV
                </button>
                {!draft && <button type="button" className="timelog-btn" onClick={openNew}><Plus size={14}/> Log time</button>}
            </div>

            {draft && (
                <form className="timelog-form" onSubmit={save} aria-label={draft.id ? 'Edit time entry' : 'Log time'}>
                    <label className="timelog-field timelog-what">
                        <span>What</span>
                        <input list="timelog-habits" value={draft.what} autoFocus placeholder="A habit, or what you did"
                               onChange={e => setDraft({...draft, what: e.target.value})}/>
                        <datalist id="timelog-habits">{habits.map(h => <option key={String(h.id)} value={h.name}/>)}</datalist>
                    </label>
                    <div className="timelog-range">
                        <label className="timelog-field"><span>From</span>
                            <input type="time" required value={draft.start} onChange={e => setDraft({...draft, start: e.target.value})}/>
                        </label>
                        <label className="timelog-field"><span>To</span>
                            <input type="time" required value={draft.end} onChange={e => setDraft({...draft, end: e.target.value})}/>
                        </label>
                    </div>
                    {draft.start && draft.end && draft.end < draft.start && <p className="timelog-hint">Ends the next day.</p>}
                    <details className="timelog-billing" open={!!(draft.client || draft.billable)}>
                        <summary><ChevronRight size={14} aria-hidden="true"/> Billing</summary>
                        <div className="timelog-billing-body">
                            <label className="timelog-field"><span>Client</span>
                                <input value={draft.client} onChange={e => setDraft({...draft, client: e.target.value})}/>
                            </label>
                            <label className="timelog-check">
                                <input type="checkbox" checked={draft.billable} onChange={e => setDraft({...draft, billable: e.target.checked})}/>
                                Billable
                            </label>
                            {draft.billable && (
                                <label className="timelog-field"><span>Rate per hour</span>
                                    <input type="number" inputMode="decimal" min={0} step="any" value={draft.rate}
                                           onChange={e => setDraft({...draft, rate: e.target.value})}/>
                                </label>
                            )}
                        </div>
                    </details>
                    <div className="timelog-actions">
                        <button type="button" className="secondary" onClick={() => setDraft(null)}>Cancel</button>
                        <button type="submit">{draft.id ? 'Save' : 'Log'}</button>
                    </div>
                </form>
            )}

            {day.entries.length === 0 ? (
                <p className="timelog-empty">
                    Nothing logged {timelogDate === todayYmd() ? 'today' : 'on this day'}. Tap Log time, start a habit's timer, or tell the assistant “I doomscrolled 12 to 12:30”.
                </p>
            ) : (
                <ul className="timelog-list">
                    {day.entries.map(e => {
                        const tag = tagOf(e);
                        const what = e.habitId || e.goalId ? (tag?.name ?? 'Removed item') : (e.note || 'Untitled');
                        return (
                            <li key={e.id} className="timelog-row">
                                <span className="timelog-when">
                                    <span><time>{formatTime12h(e.start)}</time>–<wbr/><time>{formatTime12h(e.end)}{e.overnight ? ' +1' : ''}</time></span>
                                    <strong>{formatDuration(e.minutes)}</strong>
                                </span>
                                <span className="timelog-what-cell">
                                    <span className="timelog-name">
                                        {tag && <span className="timelog-dot" style={{background: String(tag.color || 'var(--accent)')}} aria-hidden="true"/>}
                                        {what}
                                    </span>
                                    {tag && e.note && <span className="timelog-note">{e.note}</span>}
                                    {e.client && <span className="timelog-tag">{e.client}</span>}
                                    {e.billable && <span className="timelog-tag is-billable">{e.rate ? formatCurrency((e.minutes / 60) * e.rate) : 'Billable'}</span>}
                                </span>
                                <span className="timelog-row-actions">
                                    <button type="button" className="icon-btn" aria-label="Edit entry" onClick={() => openEdit(e)}><Pencil size={14}/></button>
                                    <button type="button" className="icon-btn" aria-label="Delete entry" onClick={() => remove(e)}><Trash2 size={14}/></button>
                                </span>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}

import {useEffect, useMemo, useState} from 'react';
import {Minus, Moon, Wallet} from 'lucide-react';
import BaseModal from './BaseModal';
import {storageManager} from '../services/storageManager';
import {getTodayDateStr, getTargetForDate, loadCounters, recordCounterDelta} from '../utils/counterStore';
import {getResolvedPlatformSlots, loadDispatchData, toggleSlotCompletion} from '../utils/dispatchStore';
import {buildDailyGist, clock, closeDay, saveJournal, setHabitDone, toggleGistHabit, toggleMilestoneDone, type GistHabit} from '../utils/dailyGist';
import {useCurrency} from '../hooks/useCurrency';
import type {Routine} from '../types/routine';
import type {CounterItem} from '../types/counter';
import type {WhatchadoinState} from '../types/schema';

interface DailyGistProps {
    routine: Routine;
    updateRoutineWith: (fn: (r: Routine) => Partial<Routine>) => void;
    onClose: () => void;
    onLogEarnings: () => void;
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CHIP_LIMIT = 7;
const CARRY_LIMIT = 6;
/** Today's habits grouped by when the day's template plans them; habits not on the timeline go under Anytime. */
const HABIT_GROUPS: Array<{ label: string; has: (start: number | null) => boolean }> = [
    {label: 'Morning', has: t => t !== null && t < 12 * 60},
    {label: 'Afternoon', has: t => t !== null && t >= 12 * 60 && t < 17 * 60},
    {label: 'Evening', has: t => t !== null && t >= 17 * 60},
    {label: 'Anytime', has: t => t === null}
];
const MILESTONE_LIMIT = 5;

/** Short chip label: "Fri 4", with the month only when it is not this month. */
function chipLabel(date: string, today: string) {
    return date.slice(0, 7) === today.slice(0, 7) ? dayLabel(date, {weekday: 'short', day: 'numeric'}) : dayLabel(date);
}

function dayLabel(date: string, opts: Intl.DateTimeFormatOptions = {weekday: 'short', day: 'numeric', month: 'short'}) {
    const [y = 1970, m = 1, d = 1] = date.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, opts);
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});

function habitMeta(h: GistHabit): string {
    if (h.weekly) {
        if (h.doneOn) return `weekly · done ${dayLabel(h.doneOn, {weekday: 'short'})}`;
        return h.days.length ? `weekly · ${h.days.map(d => SHORT_DAYS[d]).join(', ')}` : 'weekly';
    }
    return h.startTime === null ? '' : clock(h.startTime);
}

/** D48: one screen to close the day. Every tick writes the same data the other panes use. */
export default function DailyGist({routine, updateRoutineWith, onClose, onLogEarnings}: DailyGistProps) {
    const {formatCurrency} = useCurrency();
    const money = (n: number) => formatCurrency(n, {minimumFractionDigits: 0, maximumFractionDigits: n % 1 === 0 ? 0 : 2});
    const today = getTodayDateStr();
    const [state, setState] = useState<WhatchadoinState>(() => storageManager.getState());
    const [counters, setCounters] = useState<CounterItem[]>(loadCounters);
    const [dispatch, setDispatch] = useState(loadDispatchData);
    const [choosingCounters, setChoosingCounters] = useState(false);
    const [openCarry, setOpenCarry] = useState<Record<string, boolean>>({});
    const [allMilestones, setAllMilestones] = useState(false);
    const [allCarried, setAllCarried] = useState(false);

    useEffect(() => {
        const unsub = storageManager.subscribe(setState);
        const onCounters = () => setCounters(loadCounters());
        const onDispatch = () => setDispatch(loadDispatchData());
        window.addEventListener('whatchadoin_counters_updated', onCounters);
        window.addEventListener('whatchadoin_dispatch_updated', onDispatch);
        return () => {
            unsub();
            window.removeEventListener('whatchadoin_counters_updated', onCounters);
            window.removeEventListener('whatchadoin_dispatch_updated', onDispatch);
        };
    }, []);

    const gist = useMemo(() => buildDailyGist({
        routine,
        tasks: state.tasks.quick,
        milestones: state.milestones,
        milestonesDone: state.milestonesDone,
        coins: state.coins,
        counters,
        memos: state.plans.byRoutine[routine.id] || []
    }, today), [routine, state, counters, today]);

    const [journal, setJournal] = useState(() => ({did: gist.journal?.did || '', win: gist.journal?.win || '', lesson: gist.journal?.lesson || ''}));
    const journalDirty = journal.did !== (gist.journal?.did || '') || journal.win !== (gist.journal?.win || '') || journal.lesson !== (gist.journal?.lesson || '');
    const journalEmpty = !journal.did.trim() && !journal.win.trim() && !journal.lesson.trim();

    const slots = (dispatch.personas || []).flatMap(p => (p.platforms || []).flatMap(pl =>
        getResolvedPlatformSlots(dispatch, today, pl).map(s => ({...s, platform: pl.label}))));
    const gistCounters = gist.counterIds.map(id => counters.find(c => c.id === id)!).filter(Boolean);
    const pinned = new Set(Array.isArray(routine.gistCounterIds) ? routine.gistCounterIds : []);
    const pct = gist.score.total ? Math.round((gist.score.done / gist.score.total) * 100) : 0;
    const milestonesDue = allMilestones ? gist.milestones.due : gist.milestones.due.slice(-MILESTONE_LIMIT);

    const tickHabit = (h: GistHabit) => updateRoutineWith(r => toggleGistHabit(r, today, h));
    const tickLate = (habitId: string, date: string, done: boolean) => updateRoutineWith(r => setHabitDone(r, date, habitId, done, {late: true}));
    const addToCounter = (id: string, delta: number) => setCounters(recordCounterDelta(counters, id, delta));
    const togglePin = (id: string) => {
        const next = pinned.has(id) ? [...pinned].filter(x => x !== id) : [...pinned, id];
        updateRoutineWith(() => ({gistCounterIds: next.length ? next : undefined}));
    };
    const completeTask = (id: string) => storageManager.updateQuickTasks(prev => prev.map(t => (t.id === id ? {...t, completed: true, completedAt: new Date().toISOString()} : t)));
    const toggleMilestone = (key: string) => storageManager.updateMilestonesDone(prev => toggleMilestoneDone(prev, key));
    /** Writes the day's block into this month's journal memo; the routine fields (habit tick) are applied from the latest routine. */
    const writeJournalMemo = () => storageManager.updateMemos(routine.id, saveJournal(routine, storageManager.getMemos(routine.id).routineMemos, today, journal).memos);
    const journalFields = (r: Routine) => saveJournal(r, [], today, journal).routine;
    const saveJournalNow = () => {
        writeJournalMemo();
        updateRoutineWith(journalFields);
    };
    const closeTheDay = () => {
        // An unsaved journal is saved first, so the journal habit it ticks counts in the score.
        const withJournal = journalDirty && !journalEmpty;
        if (withJournal) writeJournalMemo();
        updateRoutineWith(r => {
            const saved = withJournal ? {...r, ...journalFields(r)} : r;
            return {...(saved === r ? {} : saved), ...closeDay(saved, today, buildDailyGist({routine: saved}, today).score)};
        });
    };

    return (
        <BaseModal title="Daily Gist" onClose={onClose} maxWidth="640px" bodyClassName="gist-body">
            <div className="gist">
                <div className="gist-score" aria-live="polite">
                    <span className="gist-date">{dayLabel(today, {weekday: 'long', day: 'numeric', month: 'long'})} · {gist.routineName}</span>
                    <span className="gist-score-line"><strong>{gist.score.done} / {gist.score.total}</strong> habits</span>
                    <span className="gist-bar" role="progressbar" aria-label="Habits done today" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                        <span style={{width: `${pct}%`}}/>
                    </span>
                </div>

                <section className="gist-section" aria-labelledby="gist-habits">
                    <h3 id="gist-habits">Today's habits</h3>
                    {gist.habits.length === 0 && <p className="gist-empty">No habits planned for today.</p>}
                    {HABIT_GROUPS.map(group => {
                        const list = gist.habits.filter(h => group.has(h.startTime));
                        if (!list.length) return null;
                        return (
                            <div key={group.label} className="gist-group">
                                <h4 className="gist-group-head">
                                    <span>{group.label}</span>
                                    <span className="gist-meta">{list.filter(h => h.done).length} / {list.length}</span>
                                </h4>
                                <ul className="gist-list gist-habits">
                                    {list.map(h => (
                                        <li key={h.id} className={`gist-row ${h.done ? 'is-done' : ''}`}>
                                            <label className="gist-check">
                                                <input type="checkbox" className="checkbox-square" checked={h.done} onChange={() => tickHabit(h)}/>
                                                <span className="gist-name">{h.name}</span>
                                            </label>
                                            {habitMeta(h) && <span className="gist-meta">{habitMeta(h)}</span>}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        );
                    })}
                </section>

                {(gistCounters.length > 0 || counters.length > 0) && (
                    <section className="gist-section" aria-labelledby="gist-counters">
                        <div className="gist-section-head">
                            <h3 id="gist-counters">Counters</h3>
                            <button type="button" className="gist-link" aria-expanded={choosingCounters} onClick={() => setChoosingCounters(o => !o)}>
                                {choosingCounters ? 'Done' : 'Choose counters'}
                            </button>
                        </div>
                        {choosingCounters && (
                            <div className="gist-chooser">
                                <p className="gist-hint">{pinned.size ? 'Shown in the gist:' : 'None chosen, so the daily counters are shown. Tick the ones you want here.'}</p>
                                <ul className="gist-chooser-list">
                                    {counters.map(c => (
                                        <li key={c.id}>
                                            <label className="gist-check">
                                                <input type="checkbox" className="checkbox-square" checked={pinned.has(c.id)} onChange={() => togglePin(c.id)}/>
                                                <span className="gist-name">{c.name}</span>
                                            </label>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                        <ul className="gist-list">
                            {gistCounters.map(c => {
                                const target = getTargetForDate(c, today);
                                const step = c.step || c.quickSteps?.[0] || 1;
                                return (
                                    <li key={c.id} className={`gist-row gist-counter ${(c.todayCount || 0) >= target && target > 0 ? 'is-done' : ''}`}>
                                        <div className="gist-counter-text">
                                            <span className="gist-name">{c.name}</span>
                                            <span className="gist-meta">
                                                {c.cadence === 'total' ? 'total' : c.cadence === 'weekly' ? 'this week' : 'today'} {c.todayCount || 0} / {target}{c.unit ? ` ${c.unit}` : ''}
                                                {(c.backlog || 0) > 0 && <> · carried {c.backlog}</>}
                                            </span>
                                        </div>
                                        <div className="gist-steps">
                                            <button type="button" className="secondary gist-step" disabled={(c.todayCount || 0) <= 0}
                                                    onClick={() => addToCounter(c.id, -step)} aria-label={`Minus ${step} ${c.name}`}>
                                                <Minus size={14} aria-hidden="true"/>
                                            </button>
                                            {(c.quickSteps || [1, 5, 10]).map(qs => (
                                                <button key={qs} type="button" className="secondary gist-step"
                                                        onClick={() => addToCounter(c.id, qs)} aria-label={`Add ${qs} ${c.name}`}>+{qs}</button>
                                            ))}
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                )}

                {gist.tasks.length > 0 && (
                    <section className="gist-section" aria-labelledby="gist-tasks">
                        <h3 id="gist-tasks">Tasks</h3>
                        <ul className="gist-list">
                            {gist.tasks.map(t => (
                                <li key={t.id} className="gist-row">
                                    <label className="gist-check">
                                        <input type="checkbox" className="checkbox-square" checked={false} onChange={() => completeTask(t.id)}/>
                                        <span className="gist-name">{t.name}</span>
                                    </label>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                {(gist.milestones.due.length > 0 || gist.milestones.upcoming.length > 0) && (
                    <section className="gist-section" aria-labelledby="gist-milestones">
                        <h3 id="gist-milestones">Milestones</h3>
                        {gist.milestones.due.length > MILESTONE_LIMIT && (
                            <button type="button" className="gist-link" onClick={() => setAllMilestones(a => !a)}>
                                {allMilestones ? 'Show the latest only' : `Show all ${gist.milestones.due.length} due`}
                            </button>
                        )}
                        <ul className="gist-list">
                            {milestonesDue.map(m => (
                                <li key={m.key} className="gist-row">
                                    <label className="gist-check">
                                        <input type="checkbox" className="checkbox-square" checked={false} onChange={() => toggleMilestone(m.key)}/>
                                        <span className="gist-name">{m.title}{m.tag && <span className="gist-tag"> @{m.tag}</span>}</span>
                                    </label>
                                    <span className={`gist-meta ${m.date < today ? 'is-late' : ''}`}>{m.date === today ? 'today' : dayLabel(m.date)}</span>
                                </li>
                            ))}
                            {gist.milestones.upcoming.map(m => (
                                <li key={m.key} className="gist-row gist-upcoming">
                                    <span className="gist-name">{m.title}{m.tag && <span className="gist-tag"> @{m.tag}</span>}</span>
                                    <span className="gist-meta">coming {dayLabel(m.date)}</span>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                {slots.length > 0 && (
                    <section className="gist-section" aria-labelledby="gist-dispatch">
                        <h3 id="gist-dispatch">Content dispatch</h3>
                        <ul className="gist-list">
                            {slots.map(s => (
                                <li key={s.id} className={`gist-row ${s.completed ? 'is-done' : ''}`}>
                                    <label className="gist-check">
                                        <input type="checkbox" className="checkbox-square" checked={s.completed}
                                               onChange={() => setDispatch(toggleSlotCompletion(dispatch, today, s.id))}/>
                                        <span className="gist-name">{s.title}</span>
                                    </label>
                                    <span className="gist-meta">{s.platform}</span>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                <section className="gist-section gist-money" aria-labelledby="gist-money">
                    <h3 id="gist-money">Money</h3>
                    <div className="gist-money-row">
                        <span className="gist-meta">
                            This month <strong>{money(gist.money.monthEarned)}</strong>
                            {gist.money.monthTarget > 0 && <> of {money(gist.money.monthTarget)}</>}
                        </span>
                        <button type="button" className="secondary gist-action" onClick={onLogEarnings}>
                            <Wallet size={15} aria-hidden="true"/> Log earnings
                        </button>
                    </div>
                </section>

                {gist.carriedOver.length > 0 && (
                    <section className="gist-section" aria-labelledby="gist-carry">
                        <h3 id="gist-carry">Carried over</h3>
                        <p className="gist-hint">Missed days wait here until done. Tap a day to mark it done late.</p>
                        <ul className="gist-list">
                            {(allCarried ? gist.carriedOver : gist.carriedOver.slice(0, CARRY_LIMIT)).map(c => {
                                const open = !!openCarry[c.habitId];
                                const shown = open ? c.dates : c.dates.slice(0, CHIP_LIMIT);
                                return (
                                    <li key={c.habitId} className="gist-carry">
                                        <span className="gist-name">{c.name} <span className="gist-meta">{c.dates.length ? `${c.dates.length} ${c.dates.length === 1 ? 'day' : 'days'}` : 'all done'}</span></span>
                                        <div className="gist-chips">
                                            {c.lateToday.map(d => (
                                                <button key={d} type="button" className="gist-chip is-done" aria-pressed="true"
                                                        onClick={() => tickLate(c.habitId, d, false)} title="Done late. Tap to undo.">
                                                    {chipLabel(d, today)} <span className="gist-chip-note">done late</span>
                                                </button>
                                            ))}
                                            {shown.map(d => (
                                                <button key={d} type="button" className="gist-chip" aria-pressed="false"
                                                        onClick={() => tickLate(c.habitId, d, true)} aria-label={`Mark ${c.name} done late for ${dayLabel(d)}`}>
                                                    {chipLabel(d, today)}
                                                </button>
                                            ))}
                                            {c.dates.length > CHIP_LIMIT && (
                                                <button type="button" className="gist-link" onClick={() => setOpenCarry(o => ({...o, [c.habitId]: !open}))}>
                                                    {open ? 'Show fewer' : `+${c.dates.length - CHIP_LIMIT} more`}
                                                </button>
                                            )}
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                        {gist.carriedOver.length > CARRY_LIMIT && (
                            <button type="button" className="gist-link" onClick={() => setAllCarried(a => !a)}>
                                {allCarried ? 'Show fewer habits' : `Show all ${gist.carriedOver.length} habits`}
                            </button>
                        )}
                    </section>
                )}

                <section className="gist-section" aria-labelledby="gist-journal">
                    <h3 id="gist-journal">Journal</h3>
                    <div className="gist-journal">
                        {([['did', 'What I did'], ['win', 'One win'], ['lesson', 'One lesson']] as const).map(([k, label]) => (
                            <label key={k} className="gist-field">
                                <span>{label}</span>
                                <textarea rows={2} value={journal[k]} onChange={e => setJournal(j => ({...j, [k]: e.target.value}))}/>
                            </label>
                        ))}
                        <div className="gist-journal-foot">
                            <span className="gist-meta">
                                {[
                                    gist.journal && !journalDirty ? `Saved in ${gist.journalMemo}` : journalDirty ? 'Not saved yet' : '',
                                    gist.journalHabitId ? 'saving ticks your journal habit' : ''
                                ].filter(Boolean).join(' · ')}
                            </span>
                            <button type="button" className="secondary gist-action" disabled={!journalDirty || journalEmpty} onClick={saveJournalNow}>
                                Save journal
                            </button>
                        </div>
                    </div>
                </section>

                <section className="gist-section" aria-labelledby="gist-tomorrow">
                    <h3 id="gist-tomorrow">Tomorrow · {dayLabel(gist.tomorrow.date, {weekday: 'long'})}</h3>
                    <ul className="gist-list">
                        {gist.tomorrow.firstBlock && (
                            <li className="gist-row gist-upcoming">
                                <span className="gist-name">{gist.tomorrow.firstBlock.name}</span>
                                <span className="gist-meta">first, {clock(gist.tomorrow.firstBlock.startTime)}</span>
                            </li>
                        )}
                        {gist.tomorrow.special.map(name => (
                            <li key={name} className="gist-row gist-upcoming">
                                <span className="gist-name">{name}</span>
                                <span className="gist-meta">only on {dayLabel(gist.tomorrow.date, {weekday: 'short'})}</span>
                            </li>
                        ))}
                        {!gist.tomorrow.firstBlock && gist.tomorrow.special.length === 0 && <li className="gist-empty">Nothing planned yet.</li>}
                    </ul>
                </section>

                <div className="gist-close">
                    {gist.closed && (
                        <p className="gist-closed" role="status">
                            <Moon size={15} aria-hidden="true"/> Day closed at {timeOf(gist.closed.at)} with {gist.closed.done} / {gist.closed.total}. Rest well.
                        </p>
                    )}
                    <button type="button" className="primary gist-close-btn" onClick={closeTheDay}>
                        {gist.closed ? 'Close the day again' : 'Close the day'}
                    </button>
                </div>
            </div>
        </BaseModal>
    );
}

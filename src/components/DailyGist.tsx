import React, {useEffect, useMemo, useState} from 'react';
import {ChevronDown, ExternalLink, Minus} from 'lucide-react';
import BaseModal from './BaseModal';
import {storageManager} from '../services/storageManager';
import {carriesOver, counterMetOn, currentCounters, getTargetForDate, measureOf, recordCounterDelta, winRule} from '../utils/counterStore';
import {beatLine, logLabel} from '../utils/counterCopy';
import {CounterLogForm} from './CounterLog';
import {counterInRoutine} from '../utils/counterScope';
import {byWeekOrder} from '../utils/localDate';
import {toggleSlotCompletion} from '../utils/dispatchStore';
import {dispatchDataOf, getResolvedPlatformSlots} from '../utils/dispatchModel';
import {useAppState} from '../hooks/useAppState';
import {useToday} from '../hooks/useToday';
import {buildDailyGist, clock, habitsOf, toggleMilestoneDone, type GistHabit} from '../utils/dailyGist';
import {runTool} from '../services/sharedTools';
import {addJournalEntry, addMissedNotes, journalNotePath, missedNotedToday} from '../services/journalStore';
import type {MissedNote} from '../utils/journal';
import {getVaultMemos} from '../services/vaultMemos';
import MentionTextarea, {type MentionOption} from './MentionTextarea';
import {parseTags} from '../utils/habitTags';
import type {Routine} from '../types/routine';
import type {CounterItem} from '../types/counter';
import type {WhatchadoinState} from '../types/schema';
import {announceTick} from '../services/habitTick';
import {DayMinutes} from './timelog/DayMinutes';
import {PlannedVsActual, TimerButton} from './timelog/HabitTimer';
import {countdown, PICK_LABEL, pickIslandItem} from '../utils/nowIsland';
import {dispatchAppEvent} from '../utils/events';

const GIST_PERIOD: Partial<Record<CounterItem['cadence'], string>> = {daily: 'today', weekly: 'this week', monthly: 'this month', yearly: 'this year'};

interface DailyGistProps {
    routine: Routine;
    updateRoutineWith: (fn: (r: Routine) => Partial<Routine>) => void;
    onClose: () => void;
    /** Web app: the journal is a life memo, so its link opens the Memo tab. */
    onOpenMemos: () => void;
    /** Public Mode: only public items; the private journal, dispatch and the counter chooser are hidden (D108) */
    isPublicView?: boolean;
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
/** "What got in the way" (section 39): a few one-tap reasons, so noting a slip takes seconds. */
const MISS_REASONS = ['tired', 'phone', 'people', 'forgot', 'plan didn\'t fit', 'other'];
const MISS_LIMIT = 5;
type MissDraft = { status?: MissedNote['status']; reason?: string };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Short chip label: "Fri 4", with the month only when it is not this month. */
function chipLabel(date: string, today: string) {
    return date.slice(0, 7) === today.slice(0, 7) ? dayLabel(date, {weekday: 'short', day: 'numeric'}) : dayLabel(date);
}

function dayLabel(date: string, opts: Intl.DateTimeFormatOptions = {weekday: 'short', day: 'numeric', month: 'short'}) {
    const [y = 1970, m = 1, d = 1] = date.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, opts);
}


function habitMeta(h: GistHabit): string {
    if (h.weekly) {
        if (h.doneOn) return `weekly · done ${dayLabel(h.doneOn, {weekday: 'short'})}`;
        return h.days.length ? `weekly · ${[...h.days].sort(byWeekOrder).map(d => SHORT_DAYS[d]).join(', ')}` : 'weekly';
    }
    return h.startTime === null ? '' : clock(h.startTime);
}

/** A Gist section that folds (his ask 2026-12-07: less scrolling). The summary keeps the title and a count. */
function Fold({id, title, meta, open, children}: { id: string; title: React.ReactNode; meta?: React.ReactNode; open?: boolean; children: React.ReactNode }) {
    return (
        <details className="gist-section gist-fold" open={open} aria-labelledby={id}>
            <summary>
                <h3 id={id}>{title}</h3>
                {meta !== undefined && <span className="gist-meta">{meta}</span>}
                <ChevronDown size={16} className="gist-fold-chev" aria-hidden="true"/>
            </summary>
            <div className="gist-fold-body">{children}</div>
        </details>
    );
}

/**
 * One Gist row's tick and name (my ask 2026-12-20): only the checkbox ticks; the name opens the item's description
 * when it has one (habit info, the counter), else it is plain text. Saves the old ⓘ button and stops mis-ticks.
 */
function TickName({checked, onToggle, name, onOpen, openLabel, children}: {
    checked: boolean; onToggle: () => void; name: string; onOpen?: () => void; openLabel?: string; children?: React.ReactNode;
}) {
    return (
        <span className="gist-check">
            <label className="gist-tick">
                <input type="checkbox" className="checkbox-square" checked={checked} onChange={onToggle} aria-label={`${checked ? 'Untick' : 'Tick'} ${name}`}/>
            </label>
            {onOpen
                ? <button type="button" className="gist-name gist-name-btn" onClick={onOpen} title={openLabel}>{name}</button>
                : <span className="gist-name">{name}</span>}
            {children}
        </span>
    );
}

/** D48: one screen for the end of the day. Every tick writes the same data the other panes use. */
export default function DailyGist({routine, updateRoutineWith, onClose, onOpenMemos, isPublicView}: DailyGistProps) {
    const today = useToday();
    const [state, setState] = useState<WhatchadoinState>(() => storageManager.getState());
    // follow the store: the assistant, the MCP (file) and the other panes all change counters and dispatch
    const storedCounters = useAppState(st => st.counters);
    const storedDispatch = useAppState(st => st.contentDispatch);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- currentCounters reads the store; storedCounters says when it changed
    const counters = useMemo<CounterItem[]>(() => currentCounters(), [storedCounters]);
    const dispatch = useMemo(() => dispatchDataOf(storedDispatch), [storedDispatch]);
    const [choosingCounters, setChoosingCounters] = useState(false);
    const [openCarry, setOpenCarry] = useState<Record<string, boolean>>({});
    const [allMilestones, setAllMilestones] = useState(false);
    const [allCarried, setAllCarried] = useState(false);

    useEffect(() => {
        return storageManager.subscribe(setState);
    }, []);

    const gist = useMemo(() => buildDailyGist({
        routine,
        tasks: state.tasks.quick,
        milestones: state.milestones,
        milestonesDone: state.milestonesDone,
        coins: state.coins,
        counters,
        routines: state.routines,
        publicOnly: !!isPublicView,
        milestonesPublic: state.milestonesPublic
    }, today), [routine, state, counters, today, isPublicView]);

    // Journal (section 38): one box; each save appends an entry to this month's note. Add as often as you like.
    const vault = getVaultMemos();
    const [entry, setEntry] = useState('');
    const [journalStatus, setJournalStatus] = useState<{ ok: boolean; text: string } | null>(null);
    const [saving, setSaving] = useState(false);
    const [notePath, setNotePath] = useState<string | null>(null);
    // @ in the journal tags any goal, habit or habit tag (his ask, 2026-12-07).
    const mentionOptions = useMemo<MentionOption[]>(() => {
        const habits = habitsOf(routine);
        const named = (list: Array<{ id: string; name?: string }> | undefined, type: string) =>
            (list || []).filter(x => x.name?.trim()).map(x => ({id: x.id, name: x.name!.trim(), type}));
        const tags = [...new Set(habits.flatMap(h => parseTags(h.tags)))].map(t => ({id: t, name: t, type: 'Tag'}));
        return [...named(habits, 'Habit'), ...named(routine.routineGoals, 'Routine goal'), ...named(state.goals.life, 'Life goal'), ...named(state.goals.money, 'Money goal'), ...tags];
    }, [routine, state.goals]);
    useEffect(() => { void journalNotePath(today).then(setNotePath); }, [today]);

    // What got in the way: planned habits whose block has ended, not done, and not noted yet today. Collapsed by default.
    const [noted, setNoted] = useState<Set<string> | null>(null);
    const [missOpen, setMissOpen] = useState(false);
    const [drafts, setDrafts] = useState<Record<string, MissDraft>>({});
    const [missAll, setMissAll] = useState(false);
    useEffect(() => { void missedNotedToday(routine, today).then(setNoted); }, [routine.id, routine.name, today]);
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    // D93: the same one habit the Now island shows (one rule, utils/nowIsland.ts)
    const pick = pickIslandItem(gist.habits, nowMin);
    const missed = noted ? gist.habits.filter(h => !h.weekly && !h.done && h.endTime !== null && h.endTime <= nowMin && !noted.has(h.name)) : [];
    const missReady = missed.filter(h => drafts[h.id]?.status && drafts[h.id]?.reason);
    const setDraft = (id: string, d: MissDraft) => setDrafts(prev => ({...prev, [id]: d}));
    const saveMissed = async () => {
        if (!missReady.length || saving) return;
        setSaving(true);
        try {
            await addMissedNotes(routine, today, missReady.map(h => ({name: h.name, start: h.startTime!, status: drafts[h.id]!.status!, reason: drafts[h.id]!.reason!})));
            setNoted(prev => new Set([...(prev || []), ...missReady.map(h => h.name)]));
            setDrafts({});
            setMissOpen(false);
            const now = new Date();
            setJournalStatus({ok: true, text: `Noted at ${clock(now.getHours() * 60 + now.getMinutes())}`});
            setNotePath(await journalNotePath(today));
        } catch (err) {
            setJournalStatus({ok: false, text: `Not saved: ${err instanceof Error ? err.message : String(err)}`});
        } finally {
            setSaving(false);
        }
    };

    const slots = (dispatch.personas || []).flatMap(p => (p.platforms || []).flatMap(pl =>
        getResolvedPlatformSlots(dispatch, today, pl).map(s => ({...s, platform: pl.label}))));
    const gistCounters = gist.counterIds.map(id => counters.find(c => c.id === id)!).filter(Boolean);
    const pinned = new Set(Array.isArray(routine.gistCounterIds) ? routine.gistCounterIds : []);
    const pct = gist.score.total ? Math.round((gist.score.done / gist.score.total) * 100) : 0;
    const milestonesDue = allMilestones ? gist.milestones.due : gist.milestones.due.slice(-MILESTONE_LIMIT);

    // one shared tick rule (tools/habits): steps and their counter links follow the habit
    const tickHabit = (h: GistHabit) => {
        // unticking clears every day it was ticked (a weekly habit may be ticked on two days); ticking marks today
        const dates = h.done ? (h.doneDays.length ? h.doneDays : [today]) : [today];
        // Undo of an untick puts back a "done late" mark too (the untick clears it)
        const lateDone = routine.lateDone as Record<string, Record<string, unknown>> | undefined;
        const lateAt = new Map(h.done ? dates.filter(d => lateDone?.[d]?.[h.id]).map(d => [d, String(lateDone![d]![h.id])]) : []);
        const set = (completed: boolean) => dates.forEach(date => runTool('toggle_habit_log', {
            habitId: h.id, date, completed, ...(completed && lateAt.has(date) ? {late: true, at: lateAt.get(date)} : {})
        }));
        set(!h.done);
        announceTick({habitId: h.id, name: h.name, date: today, done: !h.done, undo: () => set(h.done)});
    };
    const tickLate = (habitId: string, name: string, date: string, done: boolean) => {
        runTool('toggle_habit_log', {habitId, date, completed: done, late: true});
        announceTick({name, date, done, undo: () => runTool('toggle_habit_log', {habitId, date, completed: !done, late: true})});
    };
    // the name opens the description: habit info sits over the Gist; a counter lives in Counters, so the Gist steps aside
    const openHabit = (id: string) => dispatchAppEvent('open-habit-info', String(id));
    const openCounter = (id: string) => { onClose(); dispatchAppEvent('open-counter', id); };
    const addToCounter = (id: string, delta: number) => { recordCounterDelta(counters, id, delta); }; // saves; the screen follows the store
    const togglePin = (id: string) => {
        const next = pinned.has(id) ? [...pinned].filter(x => x !== id) : [...pinned, id];
        updateRoutineWith(() => ({gistCounterIds: next.length ? next : undefined}));
    };
    const completeTask = (id: string) => storageManager.updateQuickTasks(prev => prev.map(t => (t.id === id ? {...t, completed: true, completedAt: new Date().toISOString()} : t)));
    const toggleMilestone = (key: string) => storageManager.updateMilestonesDone(prev => toggleMilestoneDone(prev, key));
    /** Appends the box as one entry and ticks the journal habit; false when the write failed (the text stays in the box). */
    const addEntry = async (): Promise<boolean> => {
        const text = entry.trim();
        if (!text || saving) return !text;
        setSaving(true);
        try {
            await addJournalEntry(routine, today, text);
            // the one tick rule (steps and their counter links follow); a habit already done stays as it is
            if (gist.journalHabitId) runTool('toggle_habit_log', {habitId: gist.journalHabitId, date: today, completed: true});
            setEntry('');
            const now = new Date();
            setJournalStatus({ok: true, text: `Added at ${clock(now.getHours() * 60 + now.getMinutes())}`});
            setNotePath(await journalNotePath(today));
            return true;
        } catch (err) {
            setJournalStatus({ok: false, text: `Not saved: ${err instanceof Error ? err.message : String(err)}`});
            return false;
        } finally {
            setSaving(false);
        }
    };
    const openJournal = () => {
        if (vault && notePath) void vault.open(notePath);
        else if (!vault) onOpenMemos();
    };

    return (
        <BaseModal title="Daily Gist" onClose={onClose} maxWidth="640px" bodyClassName="gist-body">
            <div className="gist">
                <div className="gist-score" aria-live="polite">
                    <span className="gist-date">{dayLabel(today, {weekday: 'long', day: 'numeric', month: 'long'})} · {gist.routineName}</span>
                    <span className="gist-score-line"><strong>{gist.score.done} / {gist.score.total}</strong> done</span>
                    <span className="gist-bar" role="progressbar" aria-label="Habits and counters done today" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                        <span style={{width: `${pct}%`}}/>
                    </span>
                </div>

                <Fold id="gist-habits" title="Habits" meta={`${gist.habitScore.done} / ${gist.habitScore.total}`} open>
                    {gist.habits.length === 0 && <p className="gist-empty">No habits planned for today.</p>}
                    {HABIT_GROUPS.map(group => {
                        const list = gist.habits.filter(h => group.has(h.startTime));
                        if (!list.length) return null;
                        return (
                            <details key={group.label} className="gist-group" open={list.some(h => !h.done)}>
                                <summary className="gist-group-head">
                                    <span>{group.label}</span>
                                    <span className="gist-meta">{list.filter(h => h.done).length} / {list.length}</span>
                                </summary>
                                <ul className="gist-list gist-habits">
                                    {list.map(h => (
                                        <li key={h.id} className={`gist-row ${h.done ? 'is-done' : ''}${pick?.habit.id === h.id ? ` is-pick is-${pick.kind}` : ''}`}>
                                            <TickName checked={h.done} onToggle={() => tickHabit(h)} name={h.name}
                                                      onOpen={() => openHabit(h.id)} openLabel="Info and steps">
                                                {pick?.habit.id === h.id && (
                                                    <span className="gist-pick">{PICK_LABEL[pick.kind]}{pick.kind === 'next' ? ` · in ${countdown(pick.inMinutes)}` : ''}</span>
                                                )}
                                            </TickName>
                                            <DayMinutes habitId={h.id} date={today}/>
                                            {habitMeta(h) && <span className="gist-meta">{habitMeta(h)}</span>}
                                            {!h.done && <TimerButton habitId={h.id} name={h.name}/>}
                                            <PlannedVsActual habitId={h.id}/>
                                        </li>
                                    ))}
                                </ul>
                            </details>
                        );
                    })}
                </Fold>

                {(gistCounters.length > 0 || (!isPublicView && counters.length > 0)) && (
                    <Fold id="gist-counters" title="Counters" meta={gistCounters.length}>
                        {!isPublicView && (
                        <div className="gist-section-head gist-fold-actions">
                            <button type="button" className="gist-link" aria-expanded={choosingCounters} onClick={() => setChoosingCounters(o => !o)}>
                                {choosingCounters ? 'Done' : 'Choose counters'}
                            </button>
                        </div>
                        )}
                        {choosingCounters && !isPublicView && (
                            <div className="gist-chooser">
                                <p className="gist-hint">{pinned.size ? 'Shown in the gist:' : 'None chosen, so the daily counters are shown. Tick the ones you want here.'}</p>
                                <ul className="gist-chooser-list">
                                    {counters.filter(c => counterInRoutine(c, routine.id)).map(c => (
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
                                // his ask 2026-12-13: a beat counter shows its bar, a best/latest counter a Log box (items log in the Counters pane)
                                const logs = measureOf(c) !== 'total';
                                return (
                                    <li key={c.id} className={`gist-row gist-counter ${counterMetOn(c, today) ? 'is-done' : ''}`}>
                                        <div className="gist-counter-text">
                                            <button type="button" className="gist-name gist-name-btn" title="Open in Counters" onClick={() => openCounter(c.id)}>{c.name}</button>
                                            <span className="gist-meta">
                                                {winRule(c) === 'beat' ? beatLine(c) : <>
                                                    {c.cadence === 'total' ? 'total' : GIST_PERIOD[c.cadence] ?? 'today'} {c.todayCount || 0} / {target}{c.unit ? ` ${c.unit}` : ''}
                                                    {carriesOver(c) && (c.backlog || 0) > 0 && <> · carried {c.backlog}</>}
                                                </>}
                                            </span>
                                        </div>
                                        {logs ? (!c.steps?.length && (
                                            <CounterLogForm label={logLabel(c)} what={c.name} unit={c.unit} placeholder={c.step} showLabel={false}
                                                            last={c.entries?.[c.entries.length - 1]} onLog={v => addToCounter(c.id, v)}/>
                                        )) : <div className="gist-steps">
                                            <button type="button" className="secondary gist-step" disabled={(c.todayCount || 0) <= 0}
                                                    onClick={() => addToCounter(c.id, -step)} aria-label={`Minus ${step} ${c.name}`}>
                                                <Minus size={14} aria-hidden="true"/>
                                            </button>
                                            {(c.quickSteps || [1, 5, 10]).map(qs => (
                                                <button key={qs} type="button" className="secondary gist-step"
                                                        onClick={() => addToCounter(c.id, qs)} aria-label={`Add ${qs} ${c.name}`}>+{qs}</button>
                                            ))}
                                        </div>}
                                    </li>
                                );
                            })}
                        </ul>
                    </Fold>
                )}

                {gist.tasks.length > 0 && (
                    <Fold id="gist-tasks" title="Tasks" meta={gist.tasks.length}>
                        <ul className="gist-list">
                            {gist.tasks.map(t => (
                                <li key={t.id} className="gist-row">
                                    <TickName checked={false} onToggle={() => completeTask(t.id)} name={t.name}/>
                                </li>
                            ))}
                        </ul>
                    </Fold>
                )}

                {(gist.milestones.due.length > 0 || gist.milestones.upcoming.length > 0) && (
                    <Fold id="gist-milestones" title="Milestones" meta={gist.milestones.due.length ? `${gist.milestones.due.length} due` : `${gist.milestones.upcoming.length} coming`} open={gist.milestones.due.length > 0}>
                        {gist.milestones.due.length > MILESTONE_LIMIT && (
                            <button type="button" className="gist-link" onClick={() => setAllMilestones(a => !a)}>
                                {allMilestones ? 'Show the latest only' : `Show all ${gist.milestones.due.length} due`}
                            </button>
                        )}
                        <ul className="gist-list">
                            {milestonesDue.map(m => (
                                <li key={m.key} className="gist-row">
                                    <TickName checked={false} onToggle={() => toggleMilestone(m.key)} name={m.title}>
                                        {m.tag && <span className="gist-tag">@{m.tag}</span>}
                                    </TickName>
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
                    </Fold>
                )}

                {slots.length > 0 && !isPublicView && (
                    <Fold id="gist-dispatch" title="Content dispatch" meta={`${slots.filter(x => x.completed).length} / ${slots.length}`}>
                        <ul className="gist-list">
                            {slots.map(s => (
                                <li key={s.id} className={`gist-row ${s.completed ? 'is-done' : ''}`}>
                                    <TickName checked={s.completed} onToggle={() => toggleSlotCompletion(dispatch, today, s.id)} name={s.title}/>
                                    <span className="gist-meta">{s.platform}</span>
                                </li>
                            ))}
                        </ul>
                    </Fold>
                )}

                {gist.carriedOver.length > 0 && (
                    <Fold id="gist-carry" title="Carried over" meta={gist.carriedOver.length}>
                        <p className="gist-hint">Missed days wait here until done. Tap a day to mark it done late.</p>
                        <ul className="gist-list">
                            {(allCarried ? gist.carriedOver : gist.carriedOver.slice(0, CARRY_LIMIT)).map(c => {
                                const open = !!openCarry[c.habitId];
                                const shown = open ? c.dates : c.dates.slice(0, CHIP_LIMIT);
                                return (
                                    <li key={c.habitId} className="gist-carry">
                                        <span className="gist-carry-head"><button type="button" className="gist-name gist-name-btn" title="Info and steps" onClick={() => openHabit(c.habitId)}>{c.name}</button> <span className="gist-meta">{c.dates.length ? `${c.dates.length} ${c.dates.length === 1 ? 'day' : 'days'}` : 'all done'}</span></span>
                                        <div className="gist-chips">
                                            {c.lateToday.map(d => (
                                                <button key={d} type="button" className="gist-chip is-done" aria-pressed="true"
                                                        onClick={() => tickLate(c.habitId, c.name, d, false)} title="Done late. Tap to undo.">
                                                    {chipLabel(d, today)} <span className="gist-chip-note">done late</span>
                                                </button>
                                            ))}
                                            {shown.map(d => {
                                                // a habit with steps: only the steps still open that day carry over
                                                const left = c.stepsLeft?.[d];
                                                return (
                                                    <button key={d} type="button" className="gist-chip" aria-pressed="false"
                                                            onClick={() => tickLate(c.habitId, c.name, d, true)}
                                                            title={left ? `Still open: ${left.join(' · ')}. Tap to mark them done late.` : undefined}
                                                            aria-label={`Mark ${c.name} done late for ${dayLabel(d)}${left ? `, ${left.length} ${left.length === 1 ? 'step' : 'steps'} left` : ''}`}>
                                                        {chipLabel(d, today)}{left && <span className="gist-chip-note">{left.length} left</span>}
                                                    </button>
                                                );
                                            })}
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
                    </Fold>
                )}

                {!isPublicView && <Fold id="gist-journal" title="Journal" open>
                    <div className="gist-section-head gist-fold-actions">
                        {(vault ? notePath : true) ? (
                            <button type="button" className="gist-link gist-journal-open" onClick={openJournal}
                                    title={vault ? 'Open the note to read or edit it' : 'Opens the Memo tab, where this month\'s journal memo lives'}>
                                {gist.journalNote} <ExternalLink size={13} aria-hidden="true"/>
                            </button>
                        ) : (
                            <span className="gist-meta">Your first entry starts {gist.journalNote}</span>
                        )}
                    </div>
                    <div className="gist-journal">
                        {missed.length > 0 && (
                            <div className="gist-missed">
                                {!missOpen ? (
                                    <div className="gist-missed-prompt">
                                        <span className="gist-hint">{missed.length} planned {missed.length === 1 ? 'habit' : 'habits'} didn't happen on time today.</span>
                                        <button type="button" className="gist-link" aria-expanded="false" onClick={() => setMissOpen(true)}>Note why</button>
                                    </div>
                                ) : (
                                    <>
                                        <p className="gist-hint">Optional. One tap each: it shows later what gets in the way.</p>
                                        <ul className="gist-list">
                                            {(missAll ? missed : missed.slice(0, MISS_LIMIT)).map(h => {
                                                const d = drafts[h.id] || {};
                                                return (
                                                    <li key={h.id} className="gist-carry">
                                                        <span className="gist-name">{h.name} <span className="gist-meta">{clock(h.startTime!)}</span></span>
                                                        <div className="gist-chips" role="group" aria-label={`Why ${h.name} didn't happen`}>
                                                            {!d.status && (['late', 'skipped'] as const).map(st => (
                                                                <button key={st} type="button" className="gist-chip" aria-pressed="false" onClick={() => setDraft(h.id, {status: st})}>{cap(st)}</button>
                                                            ))}
                                                            {d.status && (
                                                                <button type="button" className="gist-chip is-done" aria-pressed="true" title="Tap to change" onClick={() => setDraft(h.id, {})}>{cap(d.status)}</button>
                                                            )}
                                                            {d.status && !d.reason && MISS_REASONS.map(r => (
                                                                <button key={r} type="button" className="gist-chip" aria-pressed="false" onClick={() => setDraft(h.id, {...d, reason: r})}>{cap(r)}</button>
                                                            ))}
                                                            {d.reason && (
                                                                <button type="button" className="gist-chip is-done" aria-pressed="true" title="Tap to change" onClick={() => setDraft(h.id, {status: d.status})}>{cap(d.reason)}</button>
                                                            )}
                                                        </div>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                        {missed.length > MISS_LIMIT && (
                                            <button type="button" className="gist-link" onClick={() => setMissAll(a => !a)}>
                                                {missAll ? 'Show fewer' : `+${missed.length - MISS_LIMIT} more`}
                                            </button>
                                        )}
                                        <div className="gist-journal-foot">
                                            <button type="button" className="gist-link" onClick={() => { setMissOpen(false); setDrafts({}); }}>Not now</button>
                                            <button type="button" className="secondary gist-action" disabled={!missReady.length || saving} onClick={() => void saveMissed()}>
                                                {missReady.length ? `Save ${missReady.length} to journal` : 'Save to journal'}
                                            </button>
                                        </div>
                                    </>
                                )}
                            </div>
                        )}
                        <label className="gist-field">
                            <span className="sr-only">Journal entry</span>
                            <MentionTextarea rows={4} value={entry} onChange={setEntry} options={mentionOptions}
                                             placeholder="Anything on your mind: a win, a lesson, a slip. Type @ to tag a goal, habit or tag."/>
                        </label>
                        <div className="gist-journal-foot">
                            <span className={`gist-meta ${journalStatus && !journalStatus.ok ? 'is-late' : ''}`} role="status">
                                {[journalStatus?.text, gist.journalHabitId ? 'adding ticks your journal habit' : ''].filter(Boolean).join(' · ')}
                            </span>
                            <button type="button" className="secondary gist-action" disabled={!entry.trim() || saving} onClick={() => void addEntry()}>
                                {saving ? 'Adding…' : 'Add to journal'}
                            </button>
                        </div>
                    </div>
                </Fold>}

                <Fold id="gist-tomorrow" title={`Tomorrow · ${dayLabel(gist.tomorrow.date, {weekday: 'long'})}`}>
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
                </Fold>

            </div>
        </BaseModal>
    );
}

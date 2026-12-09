import {useEffect, useMemo, useState} from 'react';
import {Check, ListChecks, Square} from 'lucide-react';
import {useAppState} from '../hooks/useAppState';
import {storageManager} from '../services/storageManager';
import {useTimer} from '../hooks/useTimeLogs';
import {runTool} from '../services/sharedTools';
import {announceTick} from '../services/habitTick';
import {runningTimer} from '../tools/timelog';
import {buildDailyGist} from '../utils/dailyGist';
import {currentCounters} from '../utils/counterStore';
import {ymdLocal} from '../utils/localDate';
import {countdown, PICK_LABEL as LABEL, pickIslandItem} from '../utils/nowIsland';
import {isPublicItem} from '../utils/publicItems';
import type {Routine} from '../types/schema';
import {clock, stopTimer, TimerButton} from './timelog/HabitTimer';
import {DayMinutes} from './timelog/DayMinutes';

export interface NowIslandProps {
    routine: Routine | null | undefined;
    isPublicView: boolean;
    onOpenGist?: () => void;
}


/** Centre of the top bar, on every tab: the running timer, else one nudge from today's timeline (utils/nowIsland.ts). */
export default function NowIsland({routine, isPublicView, onOpenGist}: NowIslandProps) {
    const timer = useTimer();
    // the habit of the routine it started in, even after a switch; primitives so this re-renders only when they change
    const timerName = useAppState(s => runningTimer(s)?.habit?.name);
    const timerPublic = useAppState(s => isPublicItem(runningTimer(s)?.habit));
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), timer ? 1000 : 20000);
        return () => clearInterval(t);
    }, [timer]);

    const minute = Math.floor(now / 60000);
    const today = ymdLocal(new Date(minute * 60000));
    const storedCounters = useAppState(s => s.counters);
    const {pick, done, total} = useMemo(() => {
        if (!routine) return {pick: null, done: 0, total: 0};
        // the very Daily Gist (one filter for Public Mode), so the island's score always equals the Gist's
        const gist = buildDailyGist({routine, counters: currentCounters(), routines: storageManager.getRoutines(), publicOnly: isPublicView,
            milestonesPublic: storageManager.getState().milestonesPublic}, today);
        const d = new Date(minute * 60000);
        return {pick: pickIslandItem(gist.habits, d.getHours() * 60 + d.getMinutes()), done: gist.score.done, total: gist.score.total};
    // eslint-disable-next-line react-hooks/exhaustive-deps -- currentCounters reads the store; storedCounters says when it changed
    }, [routine, isPublicView, today, minute, storedCounters]);

    // At rest (nothing due, the day is over, or a private timer in Public Mode) the island is the way into the Gist (his ask, 2026-12-08).
    const rest = (
        <div className="now-island-slot">
            <div className="now-island is-rest">
                <button type="button" className="now-island-main" onClick={onOpenGist} title="Daily Gist: tick everything for today" aria-label={`Daily Gist, ${done} of ${total} done today`}>
                    <ListChecks size={15} className="now-island-icon" aria-hidden="true"/>
                    <span className="now-island-name">Today</span>
                    {total > 0 && <span className="now-island-meta">{done} / {total}</span>}
                </button>
            </div>
        </div>
    );

    if (timer) {
        if (isPublicView && !timerPublic) return rest;
        const name = timerName || 'Timer';
        return (
            <div className="now-island-slot">
                <div className="now-island is-running" role="group" aria-label={`${name} timer running`}>
                    <button type="button" className="now-island-main" onClick={onOpenGist} title="Open the Daily Gist">
                        <span className="now-island-dot" aria-hidden="true"/>
                        <span className="now-island-name">{name}</span>
                        <span className="now-island-clock">{clock(now - Date.parse(timer.start))}</span>
                    </button>
                    <button type="button" className="now-island-btn is-stop" aria-label={`Stop ${name} timer`}
                            title="Stop: ticks the habit and logs the time" onClick={stopTimer}>
                        <Square size={12} fill="currentColor"/>
                    </button>
                </div>
            </div>
        );
    }

    if (!pick) return rest;
    const {kind, habit} = pick;
    return (
        <div className="now-island-slot">
            <div className={`now-island is-${kind}${kind === 'now' && pick.late ? ' is-late' : ''}`} role="group" aria-label={`${LABEL[kind]}: ${habit.name}`}>
                <button type="button" className="now-island-main" onClick={onOpenGist} title={`${habit.name}: open the Daily Gist`}>
                    <span className="now-island-label">{LABEL[kind]}</span>
                    <span className="now-island-name">{habit.name}</span>
                    {kind === 'next' && <span className="now-island-meta">in {countdown(pick.inMinutes)}</span>}
                    {kind !== 'next' && <DayMinutes habitId={habit.id} date={today}/>}
                </button>
                {kind !== 'next' && (<>
                    <TimerButton habitId={habit.id} name={habit.name}/>
                    <button type="button" className="now-island-btn is-tick" aria-label={`Mark ${habit.name} done`} title="Done"
                            onClick={() => {
                                if (!runTool('toggle_habit_log', {habitId: habit.id, date: today, completed: true})) return;
                                announceTick({habitId: habit.id, name: habit.name, date: today, done: true,
                                    undo: () => runTool('toggle_habit_log', {habitId: habit.id, date: today, completed: false})});
                            }}>
                        <Check size={14} strokeWidth={2.5}/>
                    </button>
                </>)}
            </div>
        </div>
    );
}

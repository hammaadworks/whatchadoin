import {useEffect, useMemo, useState} from 'react';
import {Play, Square} from 'lucide-react';
import {useAppState} from '../../hooks/useAppState';
import {useTimeLogs, useTimer} from '../../hooks/useTimeLogs';
import {runTool} from '../../services/sharedTools';
import {plannedMinutes, plannedVsActual, runningTimer} from '../../tools/timelog';
import {isPublicItem} from '../../utils/publicItems';
import {formatDuration} from '../../utils';
import {toast} from '../../utils/toast';

/** ▶/■ on a habit (UX rule 2): one timer at a time, so the button hides on other habits while one runs. */
export function TimerButton({habitId, name}: {habitId: string; name: string}) {
    const timer = useTimer();
    if (timer && timer.habitId !== habitId) return null;
    const running = !!timer;
    return (
        <button type="button" className={`timer-btn${running ? ' is-running' : ''}`}
                aria-label={running ? `Stop ${name} timer` : `Start ${name} timer`}
                title={running ? 'Stop: ticks the habit and logs the time' : 'Start timer'}
                onClick={e => {
                    e.stopPropagation();
                    if (running) stopTimer(); else runTool('start_timer', {habitId});
                }}>
            {running ? <Square size={12} fill="currentColor"/> : <Play size={12} fill="currentColor"/>}
        </button>
    );
}

function stopTimer() {
    const out = runTool('stop_timer');
    if (out?.message) toast([out.message, ...(out.warnings ?? [])].join(' '));
}

const clock = (ms: number) => {
    const t = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const mmss = `${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`;
    return h ? `${h}:${mmss}` : mmss;
};

/** Header pill "● Boxing 12:34 ■" while a timer runs, on every screen (hidden in Public Mode for a private habit). */
export function TimerPill({isPublicView}: {isPublicView: boolean}) {
    const timer = useTimer();
    // the habit of the routine it started in, even after a switch; primitives so the pill re-renders only when they change
    const habitName = useAppState(s => runningTimer(s)?.habit?.name);
    const habitPublic = useAppState(s => isPublicItem(runningTimer(s)?.habit));
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!timer) return;
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [timer]);
    if (!timer || (isPublicView && !habitPublic)) return null;
    const name = habitName || 'Timer';
    return (
        <span className="timer-pill" role="status">
            <span className="timer-pill-dot" aria-hidden="true"/>
            <span className="timer-pill-name">{name}</span>
            <span className="timer-pill-clock">{clock(now - Date.parse(timer.start))}</span>
            <button type="button" className="timer-pill-stop" aria-label={`Stop ${name} timer`} onClick={stopTimer}>
                <Square size={11} fill="currentColor"/>
            </button>
        </span>
    );
}

/** "planned 30m · actual avg 38m" (UX rule 4): quiet until 3 timed sessions, highlighted only when off by >20%. */
export function PlannedVsActual({habitId, plannedShown = false}: {habitId: string; plannedShown?: boolean}) {
    const planned = useAppState(s => plannedMinutes(s, habitId));
    const timeLogs = useTimeLogs();
    const pv = useMemo(() => plannedVsActual(planned, timeLogs, habitId), [planned, timeLogs, habitId]);
    if (!pv.enoughData || !pv.plannedMinutes) return null;
    return (
        <span className={`time-insight${pv.offBy ? ' is-off' : ''}`}
              title={`Average of ${pv.sessions} timed sessions in the last 2 weeks`}>
            {plannedShown ? '' : `planned ${formatDuration(pv.plannedMinutes)} · `}actual avg {formatDuration(pv.actualAvgMinutes!)}
        </span>
    );
}

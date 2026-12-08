import {useMemo} from 'react';
import {Play, Square} from 'lucide-react';
import {useAppState} from '../../hooks/useAppState';
import {useTimeLogs, useTimer} from '../../hooks/useTimeLogs';
import {runTool} from '../../services/sharedTools';
import {plannedMinutes, plannedVsActual} from '../../tools/timelog';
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

/** ■ (D95): saves the session, says so, and Undo takes it back (the entry, and the tick if ■ made one). */
export function stopTimer() {
    const out = runTool('stop_timer');
    if (!out?.message) return;
    const entry = out.entry as {id: string; habitId?: string; date: string} | undefined;
    const undo = entry ? () => {
        runTool('delete_timelog', {id: entry.id});
        if (out.ticked && entry.habitId) runTool('toggle_habit_log', {habitId: entry.habitId, date: entry.date, completed: false});
    } : undefined;
    toast([out.message, ...(out.warnings ?? [])].join(' '), undo);
}

export const clock = (ms: number) => {
    const t = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const mmss = `${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`;
    return h ? `${h}:${mmss}` : mmss;
};

/** "planned 30m · actual avg 38m" (UX rule 4): per day; quiet until 3 timed days, highlighted only when off by >20%. */
export function PlannedVsActual({habitId, plannedShown = false}: {habitId: string; plannedShown?: boolean}) {
    const planned = useAppState(s => plannedMinutes(s, habitId));
    const timeLogs = useTimeLogs();
    const pv = useMemo(() => plannedVsActual(planned, timeLogs, habitId), [planned, timeLogs, habitId]);
    if (!pv.enoughData || !pv.plannedMinutes) return null;
    return (
        <span className={`time-insight${pv.offBy ? ' is-off' : ''}`}
              title={`Average of ${pv.days} timed days in the last 2 weeks`}>
            {plannedShown ? '' : `planned ${formatDuration(pv.plannedMinutes)} · `}actual avg {formatDuration(pv.actualAvgMinutes!)}
        </span>
    );
}

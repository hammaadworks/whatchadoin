import {useAppState} from '../../hooks/useAppState';
import {isTracked, minutesOn, plannedMinutes, streakOf} from '../../tools/timelog';
import {formatDuration} from '../../utils';
import {todayYmd} from '../../utils/localDate';

/** D97: "30 / 45m" for a Track time habit that is started but not finished that day; nothing otherwise. */
export function DayMinutes({habitId, date}: { habitId: string; date: string }) {
    const tracked = useAppState(s => isTracked(s, habitId));
    const done = useAppState(s => minutesOn(s, habitId, date));
    const planned = useAppState(s => plannedMinutes(s, habitId));
    if (!tracked || done <= 0 || (planned > 0 && done >= planned)) return null;
    return (
        <span className="day-minutes" title={planned ? `${formatDuration(done)} of ${formatDuration(planned)} today; ${formatDuration(planned - done)} to go` : `${formatDuration(done)} today`}>
            {planned ? `${done} / ${formatDuration(planned)}` : formatDuration(done)}
        </span>
    );
}

/** D103: days in a row he showed up, said quietly ("12 days"); hidden below 2 so a fresh habit stays clean. */
export function StreakChip({habitId}: { habitId: string }) {
    const days = useAppState(s => streakOf(s, habitId, todayYmd()));
    if (days < 2) return null;
    return <span className="streak-chip" title="Days in a row you showed up (any minutes count; only planned days)">{days} days</span>;
}

import {storageManager} from './storageManager';
import {runTool} from './sharedTools';
import {shouldAskHowLong, suggestLog} from '../tools/timelog';
import {minutesOf, parseQuickTime, type TimeEntry} from '../utils/timeLog';
import {formatDuration, formatTime12h} from '../utils';
import {toast} from '../utils/toast';

type Range = Pick<TimeEntry, 'date' | 'start' | 'end' | 'overnight'>;

/**
 * D95: what every tick says, wherever it happened (Habits list, Calendar, Daily Gist, Now island, bundle): "X done"
 * with Undo. For a tracked habit ticked today (D96) the same toast offers the one-tap "Log" (D102 guess) and ✎ for any
 * other length or time (D101). The tick itself is the caller's; `undo` puts it back.
 */
export function announceTick({habitId, name, date, done, undo}: {
    habitId?: string; name: string; date: string; done: boolean; undo: () => void;
}) {
    if (!done) { toast(`${name} not done`, undo); return; }
    const s = storageManager.getState();
    if (!habitId || !shouldAskHowLong(s, habitId, date)) { toast(`${name} done`, undo); return; }
    const now = new Date();
    const {minutes, range} = suggestLog(s, habitId, now);
    const save = (r: Range) => {
        const out = runTool('add_timelog', {...r, habitId});
        const e = out?.entry as TimeEntry | undefined;
        if (e) toast(`Logged ${formatDuration(minutesOf(e))} for ${name} (${formatTime12h(e.start)}–${formatTime12h(e.end)}).`);
    };
    const endsNow = range?.end === `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    toast({
        message: `${name} done`,
        undo,
        action: range ? {
            label: endsNow ? `Log ${formatDuration(minutes)}` : `Log ${formatTime12h(range.start)}–${formatTime12h(range.end)}`,
            title: `${formatTime12h(range.start)}–${formatTime12h(range.end)}`,
            run: () => save(range)
        } : undefined,
        input: {
            label: `How long did ${name} take?`,
            placeholder: '10 · 7:30-8 · 7:30 20m',
            submit: text => {
                const r = parseQuickTime(text, new Date());
                if (!r) return 'Try 10, 7:30-8 or 7:30 20m (not in the future).';
                save(r);
                return null;
            }
        }
    });
}

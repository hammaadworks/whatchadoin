import {useAppState} from '../hooks/useAppState';
import {runTool} from '../services/sharedTools';
import {weekStartFrom} from '../utils/localDate';
import {WEEKDAY_NAMES} from '../tools/settings';
import Dropdown from './Dropdown';

/**
 * Settings → "Week starts on" (D114): the day every weekly rule starts on (weekly counters and habits, the Timelog's
 * weeks, the calendar). Same shared tool as the assistant and the MCP (set_week_start).
 */
export default function WeekStartSetting() {
    const day = weekStartFrom(useAppState(s => s.settings.weekStart));
    return (
        <div style={{display: 'flex', flexDirection: 'column', gap: '8px'}}>
            <label style={{fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-secondary)'}}>
                Week starts on
            </label>
            <Dropdown
                options={WEEKDAY_NAMES.map((name, i) => ({value: String(i), label: name}))}
                value={String(day)}
                onChange={(val) => runTool('set_week_start', {day: String(val)})}
            />
            <span style={{fontSize: '0.8rem', color: 'var(--text-secondary)'}}>
                Weekly counters and habits start fresh on this day. A weekly counter keeps this week's count until the new start day.
            </span>
        </div>
    );
}

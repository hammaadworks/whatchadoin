/** Settings tools, written once (Phase 4). */
import type { SharedTool } from './common.ts';
import { normalizeDayName } from '../utils/time.ts';
import { setWeekStart } from '../utils/localDate.ts';

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const settingsTools = {
    set_currency: (s, i) => {
        const code = String(i.currency ?? '').toUpperCase().trim();
        if (!/^[A-Z]{3}$/.test(code)) throw new Error('currency is required as a 3-letter code, e.g. INR.');
        return { state: { ...s, settings: { ...s.settings, currency: code } }, result: { success: true, currency: code, message: `Set currency to ${code}.` } };
    },

    /**
     * "Week starts on" (D114). Weekly counters keep this week's count, which runs until the next start day under the
     * new rule (utils/counterModel periodStart). Sunday is stored as absent, so the default file stays as it was.
     */
    set_week_start: (s, i) => {
        const name = normalizeDayName(i.day ?? i.weekStart);
        if (!name) throw new Error("day is required: a weekday name (e.g. 'Monday', 'fri') or 0-6 (0 = Sunday).");
        const day = WEEKDAY_NAMES.indexOf(name);
        const { weekStart: _w, ...rest } = s.settings;
        setWeekStart(day); // this process follows at once; every later read sets it from the file again
        return { state: { ...s, settings: day ? { ...rest, weekStart: day } : rest }, result: { success: true, weekStart: name, message: `Weeks now start on ${name}.` } };
    }
} satisfies Record<string, SharedTool>;

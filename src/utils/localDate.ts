/**
 * Calendar dates as local 'YYYY-MM-DD' strings: the one place the app, WebMCP and the MCP server do date maths.
 * Local, never UTC: toISOString() says "yesterday" in India before 5:30 am, and new Date('YYYY-MM-DD') is UTC midnight.
 * Pure (no browser APIs), so the MCP server imports it too.
 */

export const ymdLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const todayYmd = () => ymdLocal(new Date());

/** Local midnight of a 'YYYY-MM-DD' string. */
export function parseYmd(s: string): Date {
    const [y = 1970, m = 1, d = 1] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
}

export function addDays(s: string, n: number): string {
    const d = parseYmd(s);
    d.setDate(d.getDate() + n);
    return ymdLocal(d);
}

/** Every date from `from` to `to`, both included, at most `max` of them; empty when `from` is after `to`. */
export function datesBetween(from: string, to: string, max = 365): string[] {
    const out: string[] = [];
    for (let d = from; d <= to && out.length < max; d = addDays(d, 1)) out.push(d);
    return out;
}

/** 0 = Sunday ... 6 = Saturday. */
export const weekdayOf = (s: string) => parseYmd(s).getDay();

/** The Sunday before or on `s` (a calendar fact; for "the week holding s" use weekStartOf, which follows the setting). */
export const sundayOf = (s: string) => addDays(s, -weekdayOf(s));

/*
 * "Week starts on" (his ask 2026-12-13, D114): 0 = Sunday (default) ... 6 = Saturday, stored in settings.weekStart.
 * loadState sets it on every state read and write (app, plugin and MCP all pass through it), so every weekly rule
 * (weekly counters, weekly habits, the Timelog's weeks, the calendar grid) follows the one setting.
 */
let weekStartDay = 0;
/** A valid start day (0-6), else Sunday. */
export const weekStartFrom = (d: unknown): number => { const n = Number(d); return Number.isInteger(n) && n >= 0 && n <= 6 ? n : 0; };
export const setWeekStart = (d: unknown) => { weekStartDay = weekStartFrom(d); };
export const getWeekStart = () => weekStartDay;
/** Where a weekday (0 = Sunday) sits in the user's week: 0 for the start day ... 6 (lists of days follow the setting, my ask 2026-12-19). */
export const weekPos = (day: number) => (((day - weekStartDay) % 7) + 7) % 7;
/** Sort helper: weekdays in the user's week order. */
export const byWeekOrder = (a: number, b: number) => weekPos(a) - weekPos(b);
/** First day of the week holding `s`, by the "Week starts on" setting (Sunday by default, then identical to sundayOf). */
export const weekStartOf = (s: string) => addDays(s, -((weekdayOf(s) - weekStartDay + 7) % 7));

/** 'Today' / 'Yesterday' / 'Tomorrow', else 'Mon, Dec 7' in the user's locale. */
export function formatDay(s: string, today = todayYmd()): string {
    if (s === today) return 'Today';
    if (s === addDays(today, -1)) return 'Yesterday';
    if (s === addDays(today, 1)) return 'Tomorrow';
    return parseYmd(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

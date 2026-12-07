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

/** The Sunday that starts the week holding `s` (weeks start on Sunday). */
export const sundayOf = (s: string) => addDays(s, -weekdayOf(s));

/** 'Today' / 'Yesterday' / 'Tomorrow', else 'Mon, Dec 7' in the user's locale. */
export function formatDay(s: string, today = todayYmd()): string {
    if (s === today) return 'Today';
    if (s === addDays(today, -1)) return 'Yesterday';
    if (s === addDays(today, 1)) return 'Tomorrow';
    return parseYmd(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

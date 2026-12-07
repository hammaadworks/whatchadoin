/**
 * Times of day (minutes from midnight) and weekday names: one copy for the app, WebMCP and the MCP server
 * (they used to have one each, and the app's day parser read 't' as Tuesday). Pure, no browser APIs.
 */

export const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export type DayOfWeek = typeof DAYS_OF_WEEK[number];

/** JS/app numeric convention: 0=Sunday, 1=Monday ... 6=Saturday. */
const NUMERIC_DAYS: DayOfWeek[] = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Accepts 'Monday', 'mon', 'MON', 1 or '1' (0=Sunday..6=Saturday) and returns the full weekday name the app reads. */
export function normalizeDayName(day: string | number | null | undefined): DayOfWeek | null {
    if (day === null || day === undefined) return null;
    const s = String(day).trim().toLowerCase();
    if (!s) return null;
    if (/^[0-6]$/.test(s)) return NUMERIC_DAYS[Number(s)]!;
    if (s.length < 2) return null; // 't' / 's' are ambiguous
    return DAYS_OF_WEEK.find(d => d.toLowerCase().startsWith(s.slice(0, 3))) ?? null;
}

/**
 * The app reads `dayMapping['Monday']` (full weekday names). Older/default states may hold numeric keys (0=Sun..6=Sat)
 * or short/lowercase names. Returns a copy keyed by full weekday names only; a name key wins over a numeric one.
 */
export function normalizeDayMapping(mapping: Record<string, string> | null | undefined): Record<string, string> {
    const out: Record<string, string> = {};
    if (!mapping || typeof mapping !== 'object') return out;
    const entries = Object.entries(mapping);
    // numeric / short keys first, full names last so they win
    entries.sort(([a], [b]) => Number(DAYS_OF_WEEK.includes(a as DayOfWeek)) - Number(DAYS_OF_WEEK.includes(b as DayOfWeek)));
    for (const [k, v] of entries) {
        const day = normalizeDayName(k);
        if (day && typeof v === 'string') out[day] = v;
    }
    return out;
}

/** '2:30 PM', '14:30', '2pm', '840' (minutes) or a number → minutes from midnight, clamped to 0..1439. */
export function parseTimeStringToMinutes(val: string | number): number {
    if (typeof val === 'number') return clampMinutes(Math.round(val));
    if (!val) return 0;
    const str = String(val).trim().toLowerCase();
    if (/^\d+$/.test(str)) return clampMinutes(parseInt(str, 10));

    const isPm = /pm/i.test(str);
    const isAm = /am/i.test(str);
    const [hPart = '0', mPart = '0'] = str.replace(/[apm\s]/gi, '').split(':');
    let h = parseInt(hPart || '0', 10);
    if (isPm && h < 12) h += 12;
    if (isAm && h === 12) h = 0;
    return clampMinutes(h * 60 + parseInt(mPart || '0', 10));
}

const clampMinutes = (m: number) => Math.max(0, Math.min(1439, m));

/** Minutes from midnight → '2:30 PM'. */
export function formatMinutesToTime(minutes: number): string {
    const h = Math.floor(minutes / 60) % 24;
    const m = (minutes % 60).toString().padStart(2, '0');
    const ampm = h >= 12 ? 'PM' : 'AM';
    const displayH = h % 12 === 0 ? 12 : h % 12;
    return `${displayH}:${m} ${ampm}`;
}

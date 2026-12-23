/**
 * Moment.js format strings, English locale, for the places that cannot load Obsidian's own `moment` (the MCP server):
 * the user's Daily Notes "Date format" names their daily note (D135). Obsidian documents that format as Moment.js
 * (https://obsidian.md/help/plugins/daily-notes). The plugin uses Obsidian's bundled moment instead; tests compare
 * the two on many formats and dates, so both name the same note.
 *
 * Tokens follow moment's own tokenizer (same regex), so literal text, `[escaped words]` and `\x` behave the same.
 * A moment token not implemented here (fractions, time zones, eras, locale long-date tokens like `LL`) is reported
 * instead of guessed: the caller then writes to the month note and says why.
 */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** moment's formattingTokens (moment/src/lib/format/format.js). */
const TOKENS = /(\[[^[]*\])|(\\)?([Hh]mm(ss)?|Mo|MM?M?M?|Do|DDDo|DD?D?D?|ddd?d?|do?|w[o|w]?|W[o|W]?|Qo?|N{1,5}|YYYYYY|YYYYY|YYYY|YY|y{2,4}|yo?|gg(ggg?)?|GG(GGG?)?|e|E|a|A|hh?|HH?|kk?|mm?|ss?|S{1,9}|x|X|zz?|ZZ?|.)/g;
/** moment's localFormattingTokens: expanded from the locale before formatting (not supported here). */
const LOCAL_TOKENS = /(\[[^[]*\])|(\\)?(LTS|LT|LL?L?L?|l{1,4})/g;

/** Tokens whose output depends on the locale (names, ordinals, locale weeks): English here. */
export const LOCALE_TOKENS = new Set(['Mo', 'MMM', 'MMMM', 'Do', 'DDDo', 'do', 'dd', 'ddd', 'dddd', 'e', 'w', 'ww', 'wo', 'gg', 'gggg', 'Wo', 'Qo', 'a', 'A']);

const pad = (n: number, w: number) => String(Math.abs(n)).padStart(w, '0');
const ordinal = (n: number) => {
    const b = n % 10, t = n % 100;
    return `${n}${t >= 11 && t <= 13 ? 'th' : b === 1 ? 'st' : b === 2 ? 'nd' : b === 3 ? 'rd' : 'th'}`;
};
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysInYear = (y: number) => (isLeap(y) ? 366 : 365);
const dayOfYear = (d: Date) => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) / 86_400_000) + 1;

/** moment's week rules (lib/units/week-calendar-utils.js): `dow` first day of week, `doy` the January day that is always in week 1. */
function firstWeekOffset(year: number, dow: number, doy: number) {
    const fwd = 7 + dow - doy;
    const fwdlw = (7 + new Date(Date.UTC(year, 0, fwd)).getUTCDay() - dow) % 7;
    return -fwdlw + fwd - 1;
}
const weeksInYear = (year: number, dow: number, doy: number) =>
    (daysInYear(year) - firstWeekOffset(year, dow, doy) + firstWeekOffset(year + 1, dow, doy)) / 7;
function weekOfYear(d: Date, dow: number, doy: number): { week: number; year: number } {
    const y = d.getFullYear();
    const week = Math.floor((dayOfYear(d) - firstWeekOffset(y, dow, doy) - 1) / 7) + 1;
    if (week < 1) return { week: week + weeksInYear(y - 1, dow, doy), year: y - 1 };
    if (week > weeksInYear(y, dow, doy)) return { week: week - weeksInYear(y, dow, doy), year: y + 1 };
    return { week, year: y };
}
/** English: weeks start Sunday, week 1 holds 1 January (dow 0, doy 6). ISO: Monday, 4 January (dow 1, doy 4). */
const enWeek = (d: Date) => weekOfYear(d, 0, 6);
const isoWeek = (d: Date) => weekOfYear(d, 1, 4);

function token(t: string, d: Date): string | null {
    const y = d.getFullYear(), M = d.getMonth(), D = d.getDate(), wd = d.getDay(), H = d.getHours(), m = d.getMinutes(), s = d.getSeconds();
    const h12 = H % 12 || 12;
    switch (t) {
        case 'YYYY': return y < 0 ? `-${pad(y, 4)}` : y > 9999 ? `+${y}` : pad(y, 4);
        case 'Y': return y > 9999 ? `+${y}` : pad(y, 4);
        case 'YY': return pad(y % 100, 2);
        case 'Q': return String(Math.floor(M / 3) + 1);
        case 'Qo': return ordinal(Math.floor(M / 3) + 1);
        case 'M': return String(M + 1);
        case 'MM': return pad(M + 1, 2);
        case 'Mo': return ordinal(M + 1);
        case 'MMM': return MONTHS[M]!.slice(0, 3);
        case 'MMMM': return MONTHS[M]!;
        case 'D': return String(D);
        case 'DD': return pad(D, 2);
        case 'Do': return ordinal(D);
        case 'DDD': return String(dayOfYear(d));
        case 'DDDD': return pad(dayOfYear(d), 3);
        case 'DDDo': return ordinal(dayOfYear(d));
        case 'd': return String(wd);
        case 'do': return ordinal(wd);
        case 'dd': return DAYS[wd]!.slice(0, 2);
        case 'ddd': return DAYS[wd]!.slice(0, 3);
        case 'dddd': return DAYS[wd]!;
        case 'e': return String(wd); // English weeks start on Sunday
        case 'E': return String(wd || 7);
        case 'w': return String(enWeek(d).week);
        case 'ww': return pad(enWeek(d).week, 2);
        case 'wo': return ordinal(enWeek(d).week);
        case 'W': return String(isoWeek(d).week);
        case 'WW': return pad(isoWeek(d).week, 2);
        case 'Wo': return ordinal(isoWeek(d).week);
        case 'gg': return pad(enWeek(d).year % 100, 2);
        case 'gggg': return pad(enWeek(d).year, 4);
        case 'GG': return pad(isoWeek(d).year % 100, 2);
        case 'GGGG': return pad(isoWeek(d).year, 4);
        case 'H': return String(H);
        case 'HH': return pad(H, 2);
        case 'h': return String(h12);
        case 'hh': return pad(h12, 2);
        case 'k': return String(H || 24);
        case 'kk': return pad(H || 24, 2);
        case 'm': return String(m);
        case 'mm': return pad(m, 2);
        case 's': return String(s);
        case 'ss': return pad(s, 2);
        case 'hmm': return `${h12}${pad(m, 2)}`;
        case 'hmmss': return `${h12}${pad(m, 2)}${pad(s, 2)}`;
        case 'Hmm': return `${H}${pad(m, 2)}`;
        case 'Hmmss': return `${H}${pad(m, 2)}${pad(s, 2)}`;
        case 'a': return H < 12 ? 'am' : 'pm';
        case 'A': return H < 12 ? 'AM' : 'PM';
        case 'X': return String(Math.floor(d.getTime() / 1000));
        case 'x': return String(d.getTime());
        default: return null;
    }
}

/** A single character moment prints as itself (anything its tokenizer matched only through the final `.`). */
const isMomentToken = (t: string) => t.length > 1 || /[MDdwWQNYyeEaAhHkmsSxXzZ]/.test(t);

export type FormatResult = { ok: true; text: string; localeTokens: string[] } | { ok: false; token: string };

/** `d` (local time) in a moment.js format, English locale. `localeTokens` lists the locale-dependent tokens it used. */
export function formatMoment(d: Date, format: string): FormatResult {
    LOCAL_TOKENS.lastIndex = 0;
    for (const m of format.matchAll(LOCAL_TOKENS)) if (!m[1] && !m[2]) return { ok: false, token: m[3]! };
    let out = '';
    const localeTokens: string[] = [];
    for (const m of format.matchAll(TOKENS)) {
        const [whole, bracket, escaped, t] = m;
        if (bracket) { out += bracket.slice(1, -1); continue; }
        if (escaped) { out += t!; continue; }
        const v = token(t!, d);
        if (v !== null) { out += v; if (LOCALE_TOKENS.has(t!)) localeTokens.push(t!); continue; }
        if (isMomentToken(t!)) return { ok: false, token: t! };
        out += whole;
    }
    return { ok: true, text: out, localeTokens };
}

/** "2026-12-23" (+ an optional clock) as a local Date. */
export function localDate(ymd: string, clock?: Date): Date {
    const [y = 1970, mo = 1, da = 1] = ymd.split('-').map(Number);
    return new Date(y, mo - 1, da, clock?.getHours() ?? 0, clock?.getMinutes() ?? 0, clock?.getSeconds() ?? 0);
}

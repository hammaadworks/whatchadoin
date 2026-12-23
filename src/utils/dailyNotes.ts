/**
 * The journal blends with Obsidian Daily Notes (D135). Pure rules shared by the Obsidian plugin and the MCP server
 * (each reads the vault its own way and passes the files' text in), so both pick the same note and write the same way.
 * Sources (fetched 2026-12-23) are listed in docs/JOURNAL.md.
 */
import { formatMoment, localDate } from './momentFormat.ts';
import { fenceCloses, fenceOpening, lf } from './markdownBlocks.ts';

/** Each entry goes under this heading in the day's note; the user's own writing around it is never touched. */
export const JOURNAL_HEADING = 'whatchadoin';
export const JOURNAL_HEADING_LINE = `## ${JOURNAL_HEADING}`;

/** Where the journal goes: the user's daily notes, or one note per month (D62b). */
export type JournalMode = 'daily' | 'month';

/** The Daily Notes "Date format" when none is set (Obsidian help; obsidian-daily-notes-interface DEFAULT_DAILY_NOTE_FORMAT). */
export const DEFAULT_DAILY_FORMAT = 'YYYY-MM-DD';

export interface DailyNotesSettings {
    /** Vault-relative folder ('' = vault root). */
    folder: string;
    /** Moment.js format; it may hold folders ("YYYY/MM/YYYY-MM-DD"). */
    format: string;
    /** Template note ('' = none), resolved like a link. */
    template: string;
    /** Whose settings these are. */
    source: 'periodic-notes' | 'daily-notes';
}

/** The text of the Obsidian config files involved (null = absent or unreadable). Paths are under the vault's config folder. */
export interface ObsidianConfigFiles {
    /** `core-plugins.json` */
    corePlugins?: string | null;
    /** `daily-notes.json` (the core plugin's options) */
    dailyNotes?: string | null;
    /** `community-plugins.json` (ids of enabled community plugins) */
    communityPlugins?: string | null;
    /** `plugins/periodic-notes/data.json` */
    periodicNotes?: string | null;
}
export const CONFIG_FILES: Record<keyof ObsidianConfigFiles, string> = {
    corePlugins: 'core-plugins.json',
    dailyNotes: 'daily-notes.json',
    communityPlugins: 'community-plugins.json',
    periodicNotes: 'plugins/periodic-notes/data.json',
};

const json = (text: string | null | undefined): unknown => {
    if (!text) return null;
    try { return JSON.parse(text); } catch { return null; }
};
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * Is a plugin id on in an "enabled plugins" file? `core-plugins.json` is `{"daily-notes": true, ...}` in current
 * Obsidian (seen in real vaults; older builds kept a list of ids, so a list is read too). `community-plugins.json`
 * is a list of ids.
 */
function enabledIn(file: string | null | undefined, id: string): boolean {
    const v = json(file);
    if (Array.isArray(v)) return v.includes(id);
    return obj(v)[id] === true;
}

/**
 * Periodic Notes' daily settings when that plugin is on and its daily notes are enabled. 0.0.17 (the version the
 * community store installs) keeps `daily: {enabled, folder, format, template}`; its 1.0 beta on GitHub keeps
 * calendar sets (`calendarSets[].day: {enabled, folder, format, templatePath}`, `activeCalendarSet`): both are read.
 */
function periodicDaily(files: ObsidianConfigFiles): Omit<DailyNotesSettings, 'source'> | null {
    if (!enabledIn(files.communityPlugins, 'periodic-notes')) return null;
    const p = obj(json(files.periodicNotes));
    const daily = obj(p.daily);
    if (daily.enabled === true) return { folder: text(daily.folder), format: text(daily.format), template: text(daily.template) };
    const sets = Array.isArray(p.calendarSets) ? p.calendarSets.map(obj) : [];
    const day = obj((sets.find((s) => s.id === p.activeCalendarSet) ?? sets[0])?.day);
    if (day.enabled === true) return { folder: text(day.folder), format: text(day.format), template: text(day.templatePath) };
    return null;
}

/**
 * The user's daily notes, read from Obsidian's own config: `enabled` = the core Daily Notes plugin is on, or Periodic
 * Notes is on with daily notes enabled (its settings then win, as obsidian-daily-notes-interface does). Settings come
 * with the documented defaults when the files are absent: format YYYY-MM-DD, vault root, no template.
 */
export function readDailyNotes(files: ObsidianConfigFiles): { enabled: boolean; settings: DailyNotesSettings } {
    const periodic = periodicDaily(files);
    const core = obj(json(files.dailyNotes));
    const base = periodic ?? { folder: text(core.folder), format: text(core.format), template: text(core.template) };
    return {
        enabled: !!periodic || enabledIn(files.corePlugins, 'daily-notes'),
        settings: { ...base, format: base.format || DEFAULT_DAILY_FORMAT, source: periodic ? 'periodic-notes' : 'daily-notes' },
    };
}

/** The stored "Journal goes to" choice, or the default: daily notes when the user has them on, else month notes. */
export function journalModeOf(stored: unknown, dailyNotesOn: boolean): JournalMode {
    return stored === 'daily' || stored === 'month' ? stored : dailyNotesOn ? 'daily' : 'month';
}

/**
 * A daily note's vault path from the folder and the already-formatted name, the way obsidian-daily-notes-interface
 * joins them (empty and "." parts dropped, ".md" added). null when it would leave the vault ("..").
 */
export function dailyNotePath(folder: string, name: string): string | null {
    const file = name.endsWith('.md') ? name : `${name}.md`;
    const parts = `${folder}/${file}`.replace(/\\/g, '/').split('/').filter((p) => p && p !== '.');
    if (!parts.length || parts.some((p) => p === '..')) return null;
    return parts.join('/');
}

/** How a date is formatted: Obsidian's moment in the plugin, formatMoment in the MCP. null = cannot (the caller falls back). */
export type DateFormatter = (d: Date, format: string) => string | null;

/** formatMoment as a DateFormatter (English names). */
export const englishFormatter: DateFormatter = (d, format) => {
    const r = formatMoment(d, format);
    return r.ok ? r.text : null;
};

/**
 * A new daily note from the user's template, filled the way Obsidian's Daily Notes does it (as mirrored by
 * obsidian-daily-notes-interface createDailyNote): {{date}} and {{title}} = the note's name, {{time}} = now as HH:mm,
 * {{date:FORMAT}} / {{time:FORMAT}} with an optional offset like {{date+1d:YYYY-MM-DD}} (the note's date at the
 * current clock), {{yesterday}} and {{tomorrow}} in the note's format. Unknown text is left as it is.
 */
export function fillDailyTemplate(template: string, date: string, now: Date, format: string, fmt: DateFormatter): string {
    const name = fmt(localDate(date), format) ?? date;
    const at = localDate(date, now);
    const shift = (d: Date, n: number, unit: string) => {
        const x = new Date(d);
        // moment's own reading of each letter, case kept (checked against moment 2.x): m = minutes, M = months
        const months = (k: number) => {
            const day = x.getDate();
            x.setDate(1); x.setMonth(x.getMonth() + k);
            x.setDate(Math.min(day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); // Jan 31 + 1M = Feb 28, as moment
        };
        switch (unit) {
            case 'y': case 'Y': months(12 * n); break;
            case 'Q': months(3 * n); break;
            case 'M': months(n); break;
            case 'w': case 'W': x.setDate(x.getDate() + 7 * n); break;
            case 'd': x.setDate(x.getDate() + n); break;
            case 'h': case 'H': x.setHours(x.getHours() + n); break;
            case 'm': x.setMinutes(x.getMinutes() + n); break;
            case 's': case 'S': x.setSeconds(x.getSeconds() + n); break;
            // 'q' and 'D' are no unit to moment: the date stays
        }
        return x;
    };
    const day = (n: number) => { const x = localDate(date); x.setDate(x.getDate() + n); return fmt(x, format) ?? ''; };
    return template
        .replace(/{{\s*date\s*}}/gi, name)
        .replace(/{{\s*time\s*}}/gi, fmt(now, 'HH:mm') ?? '')
        .replace(/{{\s*title\s*}}/gi, name)
        .replace(/{{\s*(date|time)\s*(([+-]\d+)([yqmwdhs]))?\s*(:.+?)?}}/gi, (whole, _k, calc, delta, unit, f) => {
            const d = calc ? shift(at, parseInt(delta, 10), unit) : at;
            return fmt(d, f ? String(f).substring(1).trim() : format) ?? whole;
        })
        .replace(/{{\s*yesterday\s*}}/gi, day(-1))
        .replace(/{{\s*tomorrow\s*}}/gi, day(1));
}

/** Headings with where each line sits, minus frontmatter and fenced code (CommonMark fences: a "## whatchadoin" inside a code block is not ours). */
type Heading = { start: number; end: number; level: number; text: string };
/** `open`: a fence still open at the end of the note (its last lines are code). */
function headings(content: string): Heading[] & { open?: { char: string; len: number } } {
    const out: Heading[] & { open?: { char: string; len: number } } = [];
    let pos = 0, first = true, inFm = false;
    let fence: { char: string; len: number } | null = null;
    for (const line of content.split('\n')) {
        const start = pos, end = pos + line.length;
        pos = end + 1;
        const t = line.replace(/\r$/, '');
        if (first && t === '---') { inFm = true; first = false; continue; }
        first = false;
        if (inFm) { if (t === '---' || t === '...') inFm = false; continue; }
        if (fence) { if (fenceCloses(t, fence)) fence = null; continue; }
        const f = fenceOpening(t);
        if (f) { fence = f; continue; }
        const h = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(t);
        if (h) out.push({ start, end, level: h[1]!.length, text: h[2] ?? '' });
    }
    if (fence) out.open = fence;
    return out;
}

const isJournalHeading = (h: { level: number; text: string }) => h.level === 2 && h.text.trim().toLowerCase() === JOURNAL_HEADING;

/** Where the `## whatchadoin` section sits: its heading line's end, and where the section ends (next heading of level 1-2). */
function sectionBounds(content: string): { headEnd: number; end: number } | null {
    const hs = headings(content);
    const i = hs.findIndex(isJournalHeading);
    if (i < 0) return null;
    const next = hs.slice(i + 1).find((h) => h.level <= 2);
    return { headEnd: hs[i]!.end, end: next ? next.start : content.length };
}

/** Does this note hold a journal section? (Public Mode hides such notes, D136.) */
export const holdsJournal = (content: string) => sectionBounds(content) !== null;

/** The section's text under `## whatchadoin` (without the heading), or null when the note has none. */
export function journalSection(content: string): string | null {
    const b = sectionBounds(content);
    return b ? lf(content.slice(b.headEnd, b.end)).replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '') : null;
}

/**
 * The note with the entry added at the end of its `## whatchadoin` section (before the next heading of the same or
 * a higher level), or with the section added at the end of the note. Everything before the section and after it
 * stays byte for byte; only blank lines at the end of our own section are tidied to one.
 */
export function appendToJournalSection(content: string, entry: string): string {
    // a note written with Windows line endings keeps them
    const nl = content.includes('\r\n') ? '\r\n' : '\n';
    const body = lf(entry).replace(/\s+$/, '').split('\n').join(nl);
    const b = sectionBounds(content);
    if (!b) {
        // a note ending inside a code block (e.g. an unclosed ```dataview) gets that block closed first, or the section
        // would be code: unreadable, added again every time, and not hidden in Public Mode (D143)
        const open = headings(content).open;
        const closed = open ? `${content}${content.endsWith(nl) || !content ? '' : nl}${open.char.repeat(open.len)}${nl}` : content;
        const sep = !closed ? '' : closed.endsWith(nl + nl) ? '' : closed.endsWith(nl) ? nl : nl + nl;
        return `${closed}${sep}${JOURNAL_HEADING_LINE}${nl}${nl}${body}${nl}`;
    }
    const kept = content.slice(b.headEnd, b.end).replace(/\s+$/, '');
    const rest = content.slice(b.end);
    return `${content.slice(0, b.headEnd)}${kept}${nl}${nl}${body}${nl}${rest ? `${nl}${rest}` : ''}`;
}

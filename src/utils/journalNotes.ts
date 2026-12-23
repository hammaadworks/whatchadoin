/**
 * Where the journal's notes are (D145): "Journal goes to" one note per month (the default), one note per day, or
 * Obsidian's daily notes (D135), and the name format of the month and day notes in whatchadoin's journal folder.
 * Pure rules shared by the Obsidian plugin and the MCP server: each passes its own date formatter (Obsidian's moment,
 * or momentFormat.ts) and its own way to read a file, so both name, find and read the same notes.
 */
import { safeNoteName, splitFrontmatter } from '../services/memoScope.ts';
import { dailyNotePath, journalSection, type DailyNotesSettings, type DateFormatter } from './dailyNotes.ts';
import { journalTitle, monthsBetween } from './journal.ts';
import { formatMoment, localDate } from './momentFormat.ts';
import { cleanVaultFolder, resolveVaultFolder, VAULT_FOLDERS } from './vaultFolders.ts';

/** "Journal goes to": one note per month (default for everyone, D145), one note per day, or Obsidian's daily notes (D135). */
export type JournalGoesTo = 'month' | 'day' | 'daily-notes';
export const JOURNAL_GOES_TO: readonly JournalGoesTo[] = ['month', 'day', 'daily-notes'];
export const JOURNAL_GOES_TO_LABEL: Readonly<Record<JournalGoesTo, string>> = { month: 'One note per month', day: 'One note per day', 'daily-notes': "Obsidian's daily notes" };

export const DEFAULT_MONTH_FORMAT = 'MMM-YY';
export const DEFAULT_DAY_FORMAT = 'YYYY-MM-DD';
/** Name formats used before the current one, kept so their notes are still read after a change (newest first). */
export const PAST_FORMATS_KEPT = 12;

export type NoteKind = 'month' | 'day';

/**
 * The stored choice as it applies: 'daily' (stored by D135 builds for "Your daily notes") is Obsidian's daily notes;
 * nothing stored is one note per month (D145 replaces D137's "daily notes whenever they are on").
 */
export function journalGoesToOf(stored: unknown): JournalGoesTo {
    if (stored === 'daily') return 'daily-notes';
    return (JOURNAL_GOES_TO as readonly unknown[]).includes(stored) ? stored as JournalGoesTo : 'month';
}

export interface JournalNotesConfig {
    goesTo: JournalGoesTo;
    /** whatchadoin's journal folder (vault-relative). */
    folder: string;
    monthFormat: string;
    dayFormat: string;
    /** Formats used before, newest first: their notes are read too. */
    pastMonthFormats: string[];
    pastDayFormats: string[];
    /** Journal folders used before, newest first: their notes are read (and hidden like the current one) too. */
    pastFolders: string[];
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const strings = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean).slice(0, PAST_FORMATS_KEPT) : []);

/** The journal settings from the plugin's data.json (the MCP reads the same file). `folderExists`: see resolveVaultFolder. */
export function journalNotesConfig(saved: Record<string, unknown> | null | undefined, folderExists: (folder: string) => boolean): JournalNotesConfig {
    const past = (saved?.journalPastFormats ?? {}) as { month?: unknown; day?: unknown };
    return {
        goesTo: journalGoesToOf(saved?.journalGoesTo),
        folder: resolveVaultFolder(saved, 'journal', folderExists),
        monthFormat: str(saved?.journalMonthFormat) || DEFAULT_MONTH_FORMAT,
        dayFormat: str(saved?.journalDayFormat) || DEFAULT_DAY_FORMAT,
        pastMonthFormats: strings(past.month),
        pastDayFormats: strings(past.day),
        pastFolders: strings(saved?.journalPastFolders).map((f) => cleanVaultFolder(f, '')).filter(Boolean),
    };
}

/**
 * A past journal folder that is (or holds) the AI or memo folder is never used (D148): it would make every note there
 * private for good, public memos and whatchadoin_ai's own captures included. Compared folded, like the privacy checks.
 */
export function safePastFolders(past: string[], own: string[]): string[] {
    const fold = (p: string) => p.trim().normalize('NFC').toLowerCase().replace(/^\/+|\/+$/g, '');
    return past.filter((p) => {
        const f = fold(p);
        return f !== '' && !own.some((o) => { const x = fold(o); return x === f || x.startsWith(`${f}/`); });
    });
}

/** Every journal folder whose notes are read and kept private: the current one first, then the past ones. */
export const journalFolders = (cfg: Pick<JournalNotesConfig, 'folder' | 'pastFolders'>) =>
    [cfg.folder, ...cfg.pastFolders].filter((f, i, all) => all.findIndex((x) => x.toLowerCase() === f.toLowerCase()) === i);

/** The past formats (or folders) after a change from `from` to `to`: `from` first, `to` and repeats dropped, at most PAST_FORMATS_KEPT. */
export function withPastFormat(past: string[], from: string, to: string): string[] {
    return [from, ...past].filter((f, i, all) => f && f !== to && all.indexOf(f) === i).slice(0, PAST_FORMATS_KEPT);
}

/** Characters a note name may not hold (Obsidian refuses them or links break on them); "/" makes folders, as in Daily Notes. */
const BAD_NAME = /[\\:*?"<>|#^[\]]/;

/** A note's path in the journal folder from a formatted name (the name may hold folders), or null when it would leave the vault. */
export const journalNotePathOf = (folder: string, name: string) => dailyNotePath(cleanVaultFolder(folder, VAULT_FOLDERS.journal), name);

const sampleDates = (kind: NoteKind): Date[] => {
    if (kind === 'month') return Array.from({ length: 24 }, (_, i) => new Date(2026 + Math.floor(i / 12), i % 12, 1));
    const out: Date[] = [];
    for (let d = new Date(2027, 0, 1); d.getFullYear() < 2029; d.setDate(d.getDate() + 1)) out.push(new Date(d)); // 2028 is a leap year
    return out;
};
/** Checks already made, per formatter (the answer depends on it), then per kind and format. */
const checked = new WeakMap<DateFormatter, Map<string, { ok: true } | { ok: false; why: string }>>();

/**
 * Can `format` name the month (or day) notes? It must give a different, valid note name to every month (day) over
 * two years, so no two periods share a note: "MMM" alone names December 2026 and December 2027 the same, so it is
 * refused. `fmt` returns null for a token it cannot format (the plugin passes moment limited to the tokens the MCP
 * server implements too, so both name notes the same).
 */
export function checkNameFormat(kind: NoteKind, format: string, fmt: DateFormatter): { ok: true; example: string } | { ok: false; why: string } {
    const f = format.trim();
    const what = kind === 'month' ? 'month' : 'day';
    if (!f) return { ok: false, why: `Type a format, e.g. ${kind === 'month' ? DEFAULT_MONTH_FORMAT : DEFAULT_DAY_FORMAT}.` };
    const key = `${kind}\u0000${f}`;
    let cache = checked.get(fmt);
    if (!cache) checked.set(fmt, cache = new Map());
    let r = cache.get(key);
    if (!r) {
        r = { ok: true };
        const seen = new Map<string, Date>();
        for (const d of sampleDates(kind)) {
            const name = fmt(d, f);
            if (name === null) { r = { ok: false, why: `"${f}" uses a date token whatchadoin cannot name notes with. Use tokens like YYYY, YY, MM, MMM, MMMM, DD, ddd.` }; break; }
            const label = (x: Date) => (kind === 'month' ? `${x.toLocaleString('en', { month: 'short' })} ${x.getFullYear()}` : `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`);
            if (!name.trim() || BAD_NAME.test(name) || dailyNotePath('', name) === null || name.split('/').some((p) => !p.trim())) {
                r = { ok: false, why: `"${f}" makes the name "${name}", which is not a valid note name (no \\ : * ? " < > | # ^ [ ], no empty folder).` };
                break;
            }
            const twin = seen.get(name.toLowerCase());
            if (twin) {
                r = { ok: false, why: `"${f}" gives two different ${what}s the same name (${label(twin)} and ${label(d)} are both "${name}"). Add the ${kind === 'month' ? 'year, e.g. MMM-YY' : 'year, month and day, e.g. YYYY-MM-DD'}.` };
                break;
            }
            seen.set(name.toLowerCase(), d);
        }
        if (cache.size > 200) cache.clear();
        cache.set(key, r);
    }
    if (!r.ok) return r;
    return { ok: true, example: fmt(kind === 'month' ? new Date(new Date().getFullYear(), new Date().getMonth(), 1) : new Date(), f)! };
}

/** formatMoment as a DateFormatter: English names, null for a token it does not implement. */
export const momentFormatter: DateFormatter = (d, f) => { const r = formatMoment(d, f); return r.ok ? r.text : null; };

/** The plugin's formatter: Obsidian's moment, refusing tokens the MCP server cannot format, so both name every note the same. */
export const sharedTokensOnly = (moment: DateFormatter): DateFormatter => (d, f) => (formatMoment(d, f).ok ? moment(d, f) : null);

const periodDate = (kind: NoteKind, date: string) => localDate(kind === 'month' ? `${date.slice(0, 7)}-01` : date);
const formatsOf = (kind: NoteKind, cfg: JournalNotesConfig) => kind === 'month'
    ? [cfg.monthFormat, DEFAULT_MONTH_FORMAT, ...cfg.pastMonthFormats]
    : [cfg.dayFormat, DEFAULT_DAY_FORMAT, ...cfg.pastDayFormats];

/**
 * Where a new entry for `date` goes in month or day mode: the configured format, else (it cannot be used here: an
 * invalid hand-edited format, or a token or language the MCP cannot match) the default format, else for a month the
 * old name "Journal — December 2026". `why` says why the configured one was not used. Never a wrongly named note:
 * every fallback is a name the readers look for.
 */
export function journalWritePath(kind: NoteKind, date: string, cfg: JournalNotesConfig, fmt: DateFormatter): { path: string; why?: string } {
    const d = periodDate(kind, date);
    const wanted = kind === 'month' ? cfg.monthFormat : cfg.dayFormat;
    const fallback = kind === 'month' ? DEFAULT_MONTH_FORMAT : DEFAULT_DAY_FORMAT;
    let why: string | undefined;
    for (const f of wanted === fallback ? [wanted] : [wanted, fallback]) {
        const c = checkNameFormat(kind, f, fmt);
        const name = c.ok ? fmt(d, f) : null;
        const path = name !== null ? journalNotePathOf(cfg.folder, name) : null;
        if (path) return { path, ...(why ? { why } : {}) };
        why ??= c.ok ? `the ${kind} name format "${f}" cannot be used here` : `the ${kind} name format "${f}" cannot be used: ${c.why}`;
    }
    return { path: legacyMonthPath(cfg.folder, date), why: why ?? `the ${kind} name format cannot be used here` };
}

/** "whatchadoin_journal/Journal — December 2026.md": the month notes' name before D145, still read. */
export const legacyMonthPath = (folder: string, date: string) => `${cleanVaultFolder(folder, VAULT_FOLDERS.journal)}/${safeNoteName(journalTitle(date))}.md`;

/**
 * Every note that may hold `date`'s month (kind month) or day entries, in the current journal folder and every past
 * one: newest rule first, no repeats.
 */
export function journalCandidatePaths(kind: NoteKind, date: string, cfg: JournalNotesConfig, fmt: DateFormatter): string[] {
    const d = periodDate(kind, date);
    const out: Array<string | null> = [];
    for (const folder of journalFolders(cfg)) {
        out.push(...formatsOf(kind, cfg).map((f) => {
            const name = fmt(d, f);
            return name === null ? null : journalNotePathOf(folder, name);
        }));
        if (kind === 'month') out.push(legacyMonthPath(folder, date));
    }
    return out.filter((p, i): p is string => !!p && out.findIndex((x) => x?.toLowerCase() === p.toLowerCase()) === i);
}

export interface MonthText { month: string; note: string; text: string }
/** A day's entries: a day note in the journal folder (whole) or a daily note's `## whatchadoin` section (D135). */
export interface DayText { date: string; note: string; text: string }
export interface JournalRead { months: MonthText[]; days: DayText[]; notice?: string }

/** How a reader opens a vault note: its stored path and text, or null when there is none. */
export type NoteReader = (path: string) => Promise<{ path: string; text: string } | null>;

/** Each YYYY-MM-DD from `from` to `to`, at most 800 days. */
export function daysBetween(from: string, to: string): string[] {
    const out: string[] = [];
    const day = localDate(from), end = localDate(to);
    for (let n = 0; day <= end && n < 800; n++, day.setDate(day.getDate() + 1)) {
        out.push(`${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`);
    }
    return out;
}

/**
 * Every journal note from `from` to `to` (YYYY-MM-DD), wherever an entry may have been written (D145): month notes
 * under any name they had (the current format, the default, past formats, "Journal — December 2026"), day notes in
 * the journal folder, and the `## whatchadoin` section of Obsidian's daily notes (`dailyPath`: that day's note, or
 * null / a reason when it cannot be named). A file is read once even when two rules name it.
 */
export async function readJournalNotes(from: string, to: string, cfg: JournalNotesConfig, fmt: DateFormatter, read: NoteReader,
    dailyPath?: (date: string) => { path: string } | { why: string } | null): Promise<JournalRead> {
    const seen = new Set<string>();
    const once = async (path: string) => {
        if (seen.has(path.toLowerCase())) return null;
        const note = await read(path);
        if (!note || seen.has(note.path.toLowerCase())) return null;
        seen.add(path.toLowerCase()); seen.add(note.path.toLowerCase());
        return note;
    };
    const months: MonthText[] = [];
    for (const month of monthsBetween(from.slice(0, 7), to.slice(0, 7))) {
        for (const p of journalCandidatePaths('month', `${month}-01`, cfg, fmt)) {
            const n = await once(p);
            if (n) months.push({ month, note: n.path, text: n.text });
        }
    }
    const days: DayText[] = [];
    let why: string | undefined;
    for (const date of daysBetween(from, to)) {
        for (const p of journalCandidatePaths('day', date, cfg, fmt)) {
            const n = await once(p);
            if (n) days.push({ date, note: n.path, text: splitFrontmatter(n.text).body });
        }
        const dp = dailyPath?.(date);
        if (dp && 'why' in dp) { why ??= dp.why; continue; }
        const n = dp ? await once(dp.path) : null;
        const section = n ? journalSection(n.text) : null;
        if (n && section !== null) days.push({ date, note: n.path, text: section });
    }
    return { months, days, ...(why ? { notice: `Daily notes were not read because ${why}; the month and day notes were. The Obsidian plugin reads them all.` } : {}) };
}

/** Obsidian's daily note for a date (D135), named by `fmt`; null when the path would leave the vault. */
export function dailyNotePathFor(date: string, s: DailyNotesSettings, fmt: DateFormatter): string | null {
    const name = fmt(localDate(date), s.format);
    return name === null ? null : dailyNotePath(s.folder, name);
}

/** What the D141 notice compares: where entries go (mode, folder, name format), as one string. */
export function journalDestinationKey(goesTo: JournalGoesTo, cfg: JournalNotesConfig, daily: DailyNotesSettings): string {
    if (goesTo === 'daily-notes') return `daily-notes|${daily.folder}|${daily.format}`;
    return `${goesTo}|${cfg.folder}|${goesTo === 'month' ? cfg.monthFormat : cfg.dayFormat}`;
}

/** The destination key an install stored before D145 (`lastJournalMode`): month notes then had the old names. */
export function legacyDestinationKey(lastMode: unknown, cfg: JournalNotesConfig, daily: DailyNotesSettings): string | null {
    if (lastMode === 'daily') return journalDestinationKey('daily-notes', cfg, daily);
    if (lastMode === 'month') return `month|${cfg.folder}|Journal — MMMM YYYY`;
    return null;
}

/** The D141 line: where entries go now. `first`: no entry went anywhere before (a new install). */
export function destinationNotice(goesTo: JournalGoesTo, cfg: JournalNotesConfig, daily: DailyNotesSettings, example: string, first: boolean): string {
    const go = first ? 'go' : 'now go';
    const where = goesTo === 'daily-notes'
        ? `your daily notes (${daily.folder || 'the vault root'}, named ${daily.format}), under "## whatchadoin"`
        : `one note per ${goesTo} in ${cfg.folder}, named like "${example}"`;
    return `Journal entries ${go} to ${where}. Change it in Settings → Journal goes to.`;
}

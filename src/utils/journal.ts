/**
 * The journal (design log section 38): ONE note per month shared by every routine (a life memo), each entry
 * appended under a heading with its day, time and routine.
 * Pure text rules shared by the app, the Obsidian plugin and the MCP server. The user edits the note freely;
 * nothing here rewrites what is already in it.
 */
import { safeNoteName } from '../services/memoScope.ts';
import { mentionTag, normName } from './lookup.ts';
import { parseClock } from './timeLog.ts';
import { lf, safeEntryBody, walkFences } from './markdownBlocks.ts';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Journal — December 2026" (also the note's file name). */
export const journalTitle = (date: string) => `Journal — ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

export const DEFAULT_JOURNAL_FOLDER = 'whatchadoin_journal';

/** A vault-relative folder from a setting, never escaping the vault: '.', '..' or an empty result give `fallback`. */
export function cleanVaultFolder(input: unknown, fallback: string): string {
    const p = (typeof input === 'string' ? input : '').trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/^\/+|\/+$/g, '');
    return !p || p.split('/').some((s) => s === '..' || s === '.') ? fallback : p;
}

/** Vault-relative path of a journal note ("whatchadoin_journal/Journal — December 2026.md"); plugin and MCP agree. */
export const journalNotePath = (folder: string, title: string) => `${cleanVaultFolder(folder, DEFAULT_JOURNAL_FOLDER)}/${safeNoteName(title)}.md`;

/** Fixed id per month for the JSON memo, so two devices creating the same month merge into one (memos union by id). */
export const journalMemoId = (date: string) => `journal-${date.slice(0, 7)}`;

/** "9:14 pm" for minutes from midnight. */
export function clockLabel(mins: number): string {
    const h = Math.floor(mins / 60) % 24;
    return `${h % 12 === 0 ? 12 : h % 12}:${String(mins % 60).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`;
}

/** "### Sun 6 Dec · 9:14 pm · Trains": when it was written and in which routine, so moods and slips can be read against the day later. */
export function journalHeading(date: string, at: Date, routine = ''): string {
    const [y = 1970, m = 1, d = 1] = date.split('-').map(Number);
    const day = DAYS[new Date(y, m - 1, d).getDay()];
    const name = routine.replace(/[·\n]/g, ' ').trim();
    return `### ${day} ${d} ${MONTHS[m - 1]!.slice(0, 3)} · ${clockLabel(at.getHours() * 60 + at.getMinutes())}${name ? ` · ${name}` : ''}`;
}

/** "### 9:14 pm · Trains": an entry in the day's own note (D135) needs no date, the note is the day. */
export function dayHeading(at: Date, routine = ''): string {
    const name = routine.replace(/[·\n]/g, ' ').trim();
    return `### ${clockLabel(at.getHours() * 60 + at.getMinutes())}${name ? ` · ${name}` : ''}`;
}

/** One entry in both forms: under a dated heading in the month note, and under a time heading in a daily note. */
export interface JournalText { month: string; day: string }

/** Top of every month note, so the user knows growth is expected. */
export const JOURNAL_INTRO = '> [!info] Raw log\n> Every entry is kept here with the time it was written, so this note keeps growing. That is fine: ask the assistant to make sense of it whenever you are free.';

/** Heading suffix of a "what got in the way" entry. */
export const MISSED_TITLE = 'What got in the way';

export interface MissedNote { name: string; start: number; status: 'late' | 'skipped'; reason: string }

/** One entry listing planned habits that did not happen on time, each with why: "- Boxing 30m (5:10 pm): skipped, tired". */
export const missedEntry = (date: string, at: Date, items: MissedNote[], routine = '') =>
    [`${journalHeading(date, at, routine)} · ${MISSED_TITLE}`, ...items.map(i => `- ${i.name} (${clockLabel(i.start)}): ${i.status}, ${i.reason}`)].join('\n');

/** A "what got in the way" entry in both forms (month note, daily note). */
export function missedText(date: string, at: Date, items: MissedNote[], routine = ''): JournalText {
    const lines = items.map(i => `- ${i.name} (${clockLabel(i.start)}): ${i.status}, ${i.reason}`);
    return { month: missedEntry(date, at, items, routine), day: [`${dayHeading(at, routine)} · ${MISSED_TITLE}`, ...lines].join('\n') };
}

/** Habit names noted as missed on a date in parsed entries (month and daily notes alike; of that routine, when given). */
export function missedNotedIn(entries: ParsedEntry[], date: string, routine = ''): Set<string> {
    const name = routine.replace(/[·\n]/g, ' ').trim();
    return new Set(entries.filter(e => e.date === date && (!name || e.routine === name)).flatMap(e => e.missed.map(m => m.habit)));
}

/** Habit names already noted in that day's "what got in the way" entries (of that routine, when given). */
export function missedNotedOn(content: string, date: string, routine = ''): Set<string> {
    const names = new Set<string>();
    const name = routine.replace(/[·\n]/g, ' ').trim();
    for (const e of entriesOn(content, date)) {
        const head = e.split('\n')[0]!;
        if (!head.endsWith(` · ${MISSED_TITLE}`) || (name && !head.includes(` · ${name} · `))) continue;
        for (const line of e.split('\n').slice(1)) {
            const m = /^- (.+) \(\d{1,2}:\d{2} [ap]m\): /.exec(line);
            if (m) names.add(m[1]!);
        }
    }
    return names;
}

/**
 * One entry: its heading, then the text as written (trailing spaces trimmed; a heading in the text becomes level 4
 * and an open code fence is closed, so the entry can never break the note's sections, D140).
 */
export const journalEntry = (date: string, text: string, at: Date, routine = '') =>
    `${journalHeading(date, at, routine)}\n${safeEntryBody(text)}`;

/** An entry in both forms (month note, daily note). */
export const journalText = (date: string, text: string, at: Date, routine = ''): JournalText =>
    ({ month: journalEntry(date, text, at, routine), day: `${dayHeading(at, routine)}\n${safeEntryBody(text)}` });

/** Blocks that start at a level-3 heading `starts` accepts, outside code fences (CRLF read as LF). */
function blocks(content: string, starts: (line: string) => boolean): string[] {
    const out: string[] = [];
    let cur: string[] | null = null;
    walkFences(lf(content).split('\n'), (line, _i, inFence) => {
        if (!inFence && line.startsWith('### ') && starts(line)) { if (cur) out.push(cur.join('\n').trim()); cur = [line]; }
        else if (cur) cur.push(line);
    }, isEntryHeading);
    if (cur) out.push((cur as string[]).join('\n').trim());
    return out;
}

/** The entries (heading + text) in a daily note's whatchadoin section, in order. */
export const dayEntries = (section: string): string[] => blocks(section, (line) => DAY_HEADING.test(line));

/** The note's text with the entry added at the end, one blank line between entries. */
export function appendEntry(content: string, entry: string): string {
    const body = content.replace(/\s+$/, '');
    return `${body ? `${body}\n\n` : ''}${entry}\n`;
}

/** A brand-new month note: a life memo (so every routine lists the same one), then the first entry. */
export const newJournalNote = (entry: string) => `---\nwhatchadoin-memo: [life]\n---\n${JOURNAL_INTRO}\n\n${entry}\n`;

/** The entries written on a date (heading + text), in order. */
export function entriesOn(content: string, date: string): string[] {
    const prefix = journalHeading(date, new Date(2000, 0, 1)).replace(/ · .*$/, ' · ');
    return blocks(content, () => true).filter((e) => e.startsWith(prefix));
}

// ---------- reading the journal for AI (audit Phase 3.3): parsed entries across months ----------

/** Something an entry can @-mention, by current name. */
export interface Mentionable { id: string; name: string; kind: 'habit' | 'goal' }
export interface ParsedEntry {
    date: string;            // YYYY-MM-DD
    time: string;            // HH:MM, 24 h
    routine: string;
    text: string;            // as written (free text; empty for a "what got in the way" entry)
    mentions: Array<{ name: string; id?: string; kind?: Mentionable['kind'] }>;
    missed: Array<{ habit: string; id?: string; time: string; status: string; reason: string }>;
}

const HEADING = /^### \w{3} (\d{1,2}) (\w{3}) · (\d{1,2}:\d{2} [ap]m)(?: · (.*))?$/;
const MISSED_LINE = /^- (.+) \((\d{1,2}:\d{2} [ap]m)\): (late|skipped), (.*)$/;

/**
 * @mentions in `text`, resolved by the current name (longest name first, so "@Boxing-30m" never stops at "@Boxing").
 * A tag that matches nothing stays a name with no id: a rename since then is reported honestly, never guessed.
 */
function mentionsIn(text: string, known: Mentionable[]): ParsedEntry['mentions'] {
    const found: Array<{ at: number; m: ParsedEntry['mentions'][number] }> = [];
    let rest = text;
    for (const k of [...known].sort((a, b) => b.name.length - a.name.length)) {
        const tag = mentionTag(k.name).toLowerCase();
        let at = rest.toLowerCase().indexOf(tag);
        while (at !== -1) {
            const after = rest[at + tag.length] ?? ' ';
            if (!/[\w-]/.test(after)) {
                found.push({ at, m: { name: k.name, id: k.id, kind: k.kind } });
                rest = rest.slice(0, at) + ' '.repeat(tag.length) + rest.slice(at + tag.length);
            }
            at = rest.toLowerCase().indexOf(tag, at + 1);
        }
    }
    for (const u of rest.matchAll(/(?<![\w@])@([\w][\w+()'-]*[\w)])/g)) found.push({ at: u.index!, m: { name: u[1]! } });
    return found.sort((a, b) => a.at - b.at).map((f) => f.m);
}

const DAY_HEADING = /^### (\d{1,2}:\d{2} [ap]m)(?: · (.*))?$/;
/** A journal entry heading (month or daily form) always starts a new entry, even after a code fence an old entry left open (D143). */
const isEntryHeading = (line: string) => HEADING.test(line) || DAY_HEADING.test(line);

/** Entries under headings `head` understands (it gives the entry's date, clock and the rest of the heading). */
/**
 * `ownSection`: the text is only ours (a daily note's whatchadoin section), so a level-3 heading that is not an entry
 * heading stays in the entry instead of ending it. Headings inside code fences never count; CRLF is read as LF.
 */
function parseWith(content: string, known: Mentionable[], head: (line: string) => { date: string; clock: string; tail: string } | null, ownSection = false): ParsedEntry[] {
    const byName = (n: string) => known.find((k) => k.kind === 'habit' && normName(k.name) === normName(n));
    const out: ParsedEntry[] = [];
    let cur: { head: { date: string; clock: string; tail: string }; lines: string[] } | null = null;
    const flush = () => {
        if (!cur) return;
        const { date, clock, tail } = cur.head;
        const missedEntry = tail === MISSED_TITLE || tail.endsWith(` · ${MISSED_TITLE}`);
        const routine = (missedEntry ? tail.slice(0, -MISSED_TITLE.length).replace(/ · $/, '') : tail).trim();
        const missed: ParsedEntry['missed'] = [];
        const free: string[] = [];
        for (const line of cur.lines) {
            const x = missedEntry ? MISSED_LINE.exec(line) : null;
            if (x) { const h = byName(x[1]!); missed.push({ habit: x[1]!, ...(h ? { id: h.id } : {}), time: parseClock(x[2]) ?? x[2]!, status: x[3]!, reason: x[4]! }); }
            else free.push(line);
        }
        const text = free.join('\n').trim();
        out.push({ date, time: parseClock(clock) ?? clock, routine, text, mentions: mentionsIn(text, known), missed });
    };
    walkFences(lf(content).split('\n'), (line, _i, inFence) => {
        const h = inFence ? null : head(line);
        if (h) { flush(); cur = { head: h, lines: [] }; } else if (!inFence && !ownSection && line.startsWith('### ')) { flush(); cur = null; } else if (cur) cur.lines.push(line);
    }, isEntryHeading);
    flush();
    return out;
}

/** A month note (`month` = YYYY-MM) as entries an AI can reason over: when, which routine, what, who/what was mentioned, why things slipped. */
export function parseJournal(content: string, month: string, known: Mentionable[]): ParsedEntry[] {
    return parseWith(content, known, (line) => {
        const m = HEADING.exec(line);
        if (!m) return null;
        const [, day, mon, clock, tail = ''] = m;
        const mi = MONTHS.findIndex((x) => x.startsWith(mon!));
        return { date: `${month.slice(0, 4)}-${String(mi + 1).padStart(2, '0')}-${day!.padStart(2, '0')}`, clock: clock!, tail };
    });
}

/** A daily note's whatchadoin section (D135) as entries: the note gives the date, each heading the time. */
export function parseDayJournal(section: string, date: string, known: Mentionable[]): ParsedEntry[] {
    return parseWith(section, known, (line) => {
        const m = DAY_HEADING.exec(line);
        return m ? { date, clock: m[1]!, tail: m[2] ?? '' } : null;
    }, true);
}

/** Every month from `from` to `to` (YYYY-MM), at most 24, so one read cannot pull years of notes by accident. */
export function monthsBetween(from: string, to: string): string[] {
    if (!/^\d{4}-\d{2}$/.test(from) || !/^\d{4}-\d{2}$/.test(to)) throw new Error('from and to must be YYYY-MM.');
    if (from > to) throw new Error(`from (${from}) is after to (${to}); from must be before to.`);
    const out: string[] = [];
    for (let [y, m] = from.split('-').map(Number) as [number, number]; `${y}-${String(m).padStart(2, '0')}` <= to; m === 12 ? (y++, m = 1) : m++) {
        out.push(`${y}-${String(m).padStart(2, '0')}`);
        if (out.length > 24) throw new Error('A journal read covers at most 24 months; ask for a shorter range.');
    }
    return out;
}

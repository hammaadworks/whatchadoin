/**
 * The vault's memo and journal notes for the MCP server, read and written on disk (the plugin does the same through Obsidian).
 * Same rules as the plugin: a memo is a note whose frontmatter has `whatchadoin-memo`; only memos are ever changed;
 * new memos go to the plugin's "Memo folder"; paths never leave the vault. Writes are atomic.
 */
import fs from 'node:fs';
import path from 'node:path';
import { memoFrontmatter, memoScopesOf, safeNoteName, splitFrontmatter, withoutMemoKey } from '../src/services/memoScope.ts';
import { appendEntry } from '../src/utils/journal.ts';
import type { JournalStore } from '../src/tools/journal.ts';
import { CONFIG_FILES, appendToJournalSection, dailyNotePath, fillDailyTemplate, readDailyNotes, type DailyNotesSettings, type DateFormatter, type ObsidianConfigFiles } from '../src/utils/dailyNotes.ts';
import { journalNotesConfig, journalWritePath, momentFormatter, readJournalNotes, safePastFolders, type JournalNotesConfig, type NoteKind } from '../src/utils/journalNotes.ts';
import { formatMoment, localDate } from '../src/utils/momentFormat.ts';
import type { VaultNotes } from '../src/tools/memos.ts';
import { pluginSettings, vaultConfigDir, vaultFolder, writeAtomic } from './store.ts';

const SKIP_DIRS = new Set(['.obsidian', '.git', '.trash', 'node_modules']);

const memoFolder = (root: string): string => vaultFolder(root, 'memo');

/** Only a note's frontmatter: the first 8 KB, or the whole file when its frontmatter runs longer (vaults are large). */
function frontmatterOf(abs: string): string {
    const fd = fs.openSync(abs, 'r');
    try {
        const buf = Buffer.alloc(8192);
        const head = buf.subarray(0, fs.readSync(fd, buf, 0, buf.length, 0)).toString('utf8');
        if (!head.startsWith('---')) return '';
        return splitFrontmatter(head).frontmatter || splitFrontmatter(fs.readFileSync(abs, 'utf8')).frontmatter;
    } finally { fs.closeSync(fd); }
}

function markdownFiles(root: string, dir = ''): string[] {
    return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDirectory()) return SKIP_DIRS.has(e.name) || e.name.startsWith('.') ? [] : markdownFiles(root, rel);
        return e.isFile() && e.name.endsWith('.md') ? [rel] : [];
    });
}

export function vaultNotes(root: string): VaultNotes {
    /** An absolute path inside the vault for a vault-relative .md path, or an error. */
    const inVault = (rel: string) => {
        const abs = path.resolve(root, rel);
        if (!rel.endsWith('.md') || !abs.startsWith(path.resolve(root) + path.sep)) throw new Error('That note is outside the vault.');
        return abs;
    };
    const text = (rel: string) => {
        const abs = inVault(rel);
        if (!fs.existsSync(abs)) throw new Error('That note no longer exists.');
        return fs.readFileSync(abs, 'utf8');
    };
    /** Only memos may be changed (the 2026-12-07 rule the plugin follows too). */
    const memoText = (rel: string) => {
        const t = text(rel);
        if (memoScopesOf(splitFrontmatter(t).frontmatter) === null) throw new Error(`"${path.basename(rel, '.md')}" is not a whatchadoin memo, so it cannot be changed.`);
        return t;
    };
    return {
        async list() {
            return markdownFiles(root).flatMap((rel) => {
                const scopes = memoScopesOf(frontmatterOf(path.join(root, rel)));
                return scopes ? [{ path: rel, name: path.basename(rel, '.md'), scopes }] : [];
            });
        },
        async read(rel) { return splitFrontmatter(text(rel)).body; },
        async write(rel, body) { writeAtomic(inVault(rel), splitFrontmatter(memoText(rel)).frontmatter + body); },
        async create({ name, scopes, body }) {
            const dir = memoFolder(root);
            const base = safeNoteName(name);
            let rel = `${dir}/${base}.md`;
            for (let i = 2; fs.existsSync(inVault(rel)); i++) rel = `${dir}/${base} ${i}.md`; // never overwrite
            writeAtomic(inVault(rel), memoFrontmatter(scopes) + (body ?? ''));
            return rel;
        },
        /** Renames the file; unlike Obsidian, links to it are not rewritten. */
        async rename(rel, name) {
            memoText(rel);
            const base = safeNoteName(name);
            if (base === path.basename(rel, '.md')) return rel;
            const target = `${path.posix.dirname(rel) === '.' ? '' : `${path.posix.dirname(rel)}/`}${base}.md`;
            if (fs.existsSync(inVault(target))) throw new Error(`A note named "${base}" already exists there.`);
            fs.renameSync(inVault(rel), inVault(target));
            return target;
        },
        async unlink(rel) {
            const { frontmatter, body } = splitFrontmatter(memoText(rel));
            writeAtomic(inVault(rel), withoutMemoKey(frontmatter) + body);
        }
    };
}

/** Obsidian's config files the journal reads, from the vault's config folder (the one the plugin records, D140). */
function obsidianConfig(root: string): ObsidianConfigFiles {
    const dir = vaultConfigDir(root);
    const out: ObsidianConfigFiles = {};
    for (const [k, rel] of Object.entries(CONFIG_FILES) as Array<[keyof ObsidianConfigFiles, string]>) {
        try { out[k] = fs.readFileSync(path.join(root, dir, rel), 'utf8'); } catch { out[k] = null; }
    }
    return out;
}

/** Tokens whose output follows a locale's week rules (first day, week 1): only English (US) rules are implemented. */
const WEEK_TOKENS = new Set(['e', 'w', 'ww', 'wo', 'gg', 'gggg']);

/**
 * A note's name from a moment format, as the plugin (Obsidian's moment) names it. English month and day names only:
 * when Obsidian runs in another language (the plugin saves its moment locale) and the format holds a name, the MCP
 * cannot be sure, so it says why instead of guessing. `what` names the format in the reason.
 */
function nameWith(d: Date, format: string, locale: unknown, what: string): { name: string } | { why: string } {
    const r = formatMoment(d, format);
    if (!r.ok) return { why: `the ${what} "${format}" uses "${r.token}", which the MCP server cannot format yet` };
    const loc = typeof locale === 'string' ? locale.toLowerCase() : '';
    // moment's "en" = US English, the rules formatMoment implements; other English locales share the names, not the weeks
    if (!loc || loc === 'en') return { name: r.text };
    const unsafe = /^en[-_]/.test(loc) ? r.localeTokens.filter((t) => WEEK_TOKENS.has(t)) : r.localeTokens;
    if (unsafe.length) return { why: `the ${what} "${format}" uses "${unsafe[0]}", which depends on Obsidian's language ("${locale}") in a way the MCP server cannot match` };
    return { name: r.text };
}


/** A path inside the vault, or null when it would leave it. */
const inside = (root: string, rel: string) => {
    const abs = path.resolve(root, rel);
    return abs.startsWith(path.resolve(root) + path.sep) ? abs : null;
};

/** The template note, found like a link: the exact path (".md" added when missing), else a note with that name. */
function templateText(root: string, template: string): string {
    if (!template) return '';
    const rel = template.replace(/\\/g, '/').replace(/^\/+/, '');
    for (const cand of [rel, rel.endsWith('.md') ? rel : `${rel}.md`]) {
        const abs = inside(root, cand);
        if (abs && fs.existsSync(abs) && fs.statSync(abs).isFile()) return fs.readFileSync(abs, 'utf8');
    }
    const base = path.posix.basename(rel.endsWith('.md') ? rel : `${rel}.md`);
    const hit = markdownFiles(root).find((f) => path.posix.basename(f) === base);
    return hit ? fs.readFileSync(path.join(root, hit), 'utf8') : '';
}

const english: DateFormatter = (d, f) => { const r = formatMoment(d, f); return r.ok ? r.text : null; };

/** The journal settings from the plugin's data.json, with the folder resolved as the plugin does (D146). */
const journalConfigOf = (root: string): JournalNotesConfig => {
    const cfg = journalNotesConfig(pluginSettings(root), () => false);
    return { ...cfg, folder: vaultFolder(root, 'journal'), pastFolders: safePastFolders(cfg.pastFolders, [vaultFolder(root, 'ai'), vaultFolder(root, 'memo')]) };
};

/**
 * The vault's journal on disk, as the plugin keeps it (D135, D145): "Journal goes to" one note per month or per day in
 * the journal folder (named with the plugin's name formats), or a `## whatchadoin` section in Obsidian's daily note
 * (same folder, format and template as Obsidian, read from the vault's config folder). Reading covers every place an
 * entry may be. The plugin writes the same notes.
 */
export function vaultJournal(root: string): JournalStore {
    const daily = () => readDailyNotes(obsidianConfig(root));
    const dayPath = (date: string, s: DailyNotesSettings, locale: unknown): { path: string } | { why: string } => {
        const n = nameWith(localDate(date), s.format, locale, 'daily note format');
        if ('why' in n) return n;
        const rel = dailyNotePath(s.folder, n.name);
        return rel && inside(root, rel) ? { path: rel } : { why: `the daily note path for ${date} would leave the vault` };
    };
    /**
     * Where an entry for `date` goes in month or day mode (whatchadoin's own notes are named in English on both sides,
     * D148), and why the configured name was not used.
     */
    const ownNote = (kind: NoteKind, date: string, cfg: JournalNotesConfig) => {
        const w = journalWritePath(kind, date, cfg, momentFormatter);
        const named = nameWith(localDate(date), kind === 'month' ? cfg.monthFormat : cfg.dayFormat, 'en', `${kind} note name format`);
        const why = w.why && 'why' in named ? named.why : w.why;
        return { rel: w.path, ...(why ? { notice: `It went to ${w.path} because ${why}.` } : {}) };
    };
    const destination = (date: string) => {
        const cfg = journalConfigOf(root);
        const locale = pluginSettings(root).momentLocale;
        if (cfg.goesTo === 'daily-notes') {
            const dn = daily();
            const p = dayPath(date, dn.settings, locale);
            if ('path' in p) return { kind: 'daily-notes' as const, rel: p.path, dn: dn.settings };
            const m = ownNote('month', date, cfg);
            return { kind: 'month' as const, rel: m.rel, notice: `It went to the month note because ${p.why}.` };
        }
        return { kind: cfg.goesTo, ...ownNote(cfg.goesTo, date, cfg) };
    };
    return {
        async read(from, to) {
            const cfg = journalConfigOf(root);
            const locale = pluginSettings(root).momentLocale;
            const { settings } = daily();
            const read = async (rel: string) => {
                const abs = inside(root, rel);
                return abs && fs.existsSync(abs) && fs.statSync(abs).isFile() ? { path: rel, text: fs.readFileSync(abs, 'utf8') } : null;
            };
            return readJournalNotes(from, to, cfg, momentFormatter, read, (date) => dayPath(date, settings, locale));
        },
        target: async (date) => destination(date).rel,
        async append(date, entry, at) {
            const d = destination(date);
            const abs = inside(root, d.rel);
            if (!abs) throw new Error('That journal note would be outside the vault.');
            if (d.kind === 'daily-notes') {
                const before = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8')
                    : fillDailyTemplate(templateText(root, d.dn.template), date, at, d.dn.format, english);
                writeAtomic(abs, appendToJournalSection(before, entry.day));
                return { note: d.rel };
            }
            // a new month or day note starts with its first entry, nothing else (D145)
            const text = d.kind === 'day' ? entry.day : entry.month;
            writeAtomic(abs, fs.existsSync(abs) ? appendEntry(fs.readFileSync(abs, 'utf8'), text) : `${text}\n`);
            return { note: d.rel, ...(d.notice ? { notice: d.notice } : {}) };
        }
    };
}

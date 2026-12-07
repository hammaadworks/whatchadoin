/**
 * The vault's memo and journal notes for the MCP server, read and written on disk (the plugin does the same through Obsidian).
 * Same rules as the plugin: a memo is a note whose frontmatter has `whatchadoin-memo`; only memos are ever changed;
 * new memos go to the plugin's "Memo folder"; paths never leave the vault. Writes are atomic.
 */
import fs from 'node:fs';
import path from 'node:path';
import { memoFrontmatter, memoScopesOf, safeNoteName, splitFrontmatter, withoutMemoKey } from '../src/services/memoScope.ts';
import { appendEntry, cleanVaultFolder, journalNotePath, journalTitle, newJournalNote } from '../src/utils/journal.ts';
import type { JournalStore } from '../src/tools/journal.ts';
import type { VaultNotes } from '../src/tools/memos.ts';
import { vaultJournalFolder, writeAtomic } from './store.ts';

const DEFAULT_MEMO_FOLDER = 'whatchadoin_memo';
const SKIP_DIRS = new Set(['.obsidian', '.git', '.trash', 'node_modules']);

function memoFolder(root: string): string {
    try {
        const cfg = JSON.parse(fs.readFileSync(path.join(root, '.obsidian', 'plugins', 'whatchadoin', 'data.json'), 'utf8'));
        return cleanVaultFolder(cfg?.memoFolder, DEFAULT_MEMO_FOLDER);
    } catch { return DEFAULT_MEMO_FOLDER; }
}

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

/** The vault's journal month notes on disk (the plugin's "Journal folder"); the plugin writes the same notes. */
export function vaultJournal(root: string): JournalStore {
    const rel = (date: string) => journalNotePath(vaultJournalFolder(root), journalTitle(date));
    return {
        async read(month) {
            const note = rel(`${month}-01`);
            const abs = path.join(root, note);
            return { note, text: fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '' };
        },
        async append(date, entry) {
            const note = rel(date);
            const abs = path.join(root, note);
            writeAtomic(abs, fs.existsSync(abs) ? appendEntry(fs.readFileSync(abs, 'utf8'), entry) : newJournalNote(entry));
            return { note };
        }
    };
}

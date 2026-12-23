import {dispatchAppEvent} from '../utils/events';
import type {JournalGoesTo, JournalRead} from '../utils/journalNotes';
/**
 * Vault memos, reached through the Obsidian plugin's bridge (window.__WHATCHADOIN_HOST__.memos).
 * Present only in plugin mode; the web app keeps its JSON memos (design log D37).
 */

export interface VaultMemoMeta {
    path: string;
    name: string;
    scopes: string[];
    ctime: number;
    mtime: number;
}

export interface VaultMemoConfig {
    memoFolder: string;
    aiFolder: string;
    /** Section 38, D146: whatchadoin's journal folder, and where the assistant saves what it distils from the journal. */
    journalFolder?: string;
    /** The current journal folder, then the ones used before (D148): all read, all private. */
    journalFolders?: string[];
    insightsTarget?: string;
    editMemosIn: 'whatchadoin' | 'obsidian';
}

export interface JournalTarget { mode: JournalGoesTo; path: string; exists: boolean }
/** "Journal goes to" (D145) and what it uses, as the plugin's settings hold it. */
export interface JournalSetup {
    goesTo: JournalGoesTo;
    /** whatchadoin's journal folder, and the month and day notes' name formats (moment tokens). */
    folder: string;
    monthFormat: string;
    dayFormat: string;
    /** Where today's entry goes now (vault path). */
    target: string;
    dailyNotesOn: boolean;
    dailyNotes: { folder: string; format: string; template: string; source: 'periodic-notes' | 'daily-notes' };
}

export interface VaultMemosHost {
    list(): Promise<VaultMemoMeta[]>;
    read(path: string): Promise<string>;
    write(path: string, body: string): Promise<void>;
    /** In the memo folder, or with `base: 'ai'` in the AI folder (D148). */
    create(req: { name: string; scopes: string[]; body?: string; subfolder?: string; base?: 'memo' | 'ai' }): Promise<string>;
    setScopes(path: string, scopes: string[]): Promise<void>;
    unlink(path: string): Promise<void>;
    rename(path: string, name: string): Promise<string>;
    resolve(link: string, from: string): Promise<string | null>;
    open(path: string): Promise<void>;
    graph(path: string): Promise<void>;
    /** Obsidian's note picker. Scopes make the note a memo; null just returns the path (goal links). */
    pick(scopes: string[] | null): Promise<string | null>;
    names(): Promise<Array<{ name: string; path: string }>>;
    config(): Promise<VaultMemoConfig>;
    /**
     * Appends one entry where "Journal goes to" says (D135, D145): the month note (`entry`), a day note or under
     * "## whatchadoin" in Obsidian's daily note (`dayEntry`), for `date`. `title` is the pre-D145 month name, kept for
     * the request's shape. Returns the note's path, and a notice when entries now go somewhere new (D141).
     */
    journal(req: { title: string; entry: string; date?: string; dayEntry?: string }): Promise<{ path: string; notice?: string }>;
    /** Every journal note with entries in the range (YYYY-MM-DD): month notes, day notes, daily notes' sections (D145). */
    journalRead(req: { from: string; to: string }): Promise<JournalRead>;
    /** Where an entry for `date` goes now: the mode, the note's path, and whether it exists yet. */
    journalTarget(date: string): Promise<JournalTarget>;
    /** "Journal goes to" and the folder, formats and daily-notes settings it uses. */
    journalSetup(): Promise<JournalSetup>;
    /** Sets "Journal goes to". */
    journalSetMode(mode: JournalGoesTo): Promise<JournalSetup>;
    /** A "Back to Memo" request made before the app was listening (taken once). */
    takeOpen(): Promise<string | null>;
    backupState(): Promise<string>;
    onChange(cb: () => void): () => void;
    onOpen(cb: (path: string) => void): () => void;
}

export function getVaultMemos(): VaultMemosHost | null {
    if (typeof window === 'undefined') return null;
    const host = (window as unknown as { __WHATCHADOIN_HOST__?: { memos?: VaultMemosHost } }).__WHATCHADOIN_HOST__;
    return host?.memos ?? null;
}

/** "Back to Memo": App switches to the Memo tab and leaves the path here; MemoPane takes it once mounted. */
export const OPEN_MEMO_EVENT = 'whatchadoin_open_memo';
let requestedMemo: string | null = null;

export function requestMemoOpen(path: string): void {
    requestedMemo = path;
    dispatchAppEvent(OPEN_MEMO_EVENT);
}

export function takeRequestedMemo(): string | null {
    const p = requestedMemo;
    requestedMemo = null;
    return p;
}

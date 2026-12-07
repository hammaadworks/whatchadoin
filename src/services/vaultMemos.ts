import {dispatchAppEvent} from '../utils/events';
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
    /** Section 38: where the journal's month notes live, and where the assistant saves what it distils from them. */
    journalFolder?: string;
    insightsTarget?: string;
    editMemosIn: 'whatchadoin' | 'obsidian';
}

export interface VaultMemosHost {
    list(): Promise<VaultMemoMeta[]>;
    read(path: string): Promise<string>;
    write(path: string, body: string): Promise<void>;
    create(req: { name: string; scopes: string[]; body?: string; subfolder?: string }): Promise<string>;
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
    /** Appends one entry to the month note in the journal folder (created as a life memo); returns its path. */
    journal(req: { title: string; entry: string }): Promise<string>;
    /** The month note's path, or null while it does not exist yet. */
    journalPath(title: string): Promise<string | null>;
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

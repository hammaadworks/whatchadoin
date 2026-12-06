/**
 * Vault memos (plugin mode): pure rules shared by the app and the Obsidian plugin.
 * A note is a memo when its frontmatter has `whatchadoin-memo: [life, public, <Routine name>...]` (design log D38).
 */

export const MEMO_KEY = 'whatchadoin-memo';
const LIFE = 'life';
const PUBLIC = 'public';

/** Names no routine may take, because they are memo scope words. */
export const RESERVED_SCOPES = [LIFE, PUBLIC];

export const isReservedRoutineName = (name: string): boolean => RESERVED_SCOPES.includes(name.trim().toLowerCase());

/** The frontmatter value as a clean list: `[a, b]`, `a`, `a, b` and an empty key all work. */
export function parseScopes(value: unknown): string[] {
    const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
    return raw.map((v) => String(v ?? '').trim()).filter(Boolean);
}

export interface MemoPlacement {
    isLife: boolean;
    isPublic: boolean;
    /** Names a routine of the active one (case-insensitive). */
    inActiveRoutine: boolean;
    /** Names routines, none of which exist, and is not a life memo: shown under "Needs a routine". */
    needsRoutine: boolean;
}

/** Where a memo shows, from its scopes and the user's routine names. No routine scope = life. */
export function placeMemo(scopes: string[], activeRoutineName: string, routineNames: string[]): MemoPlacement {
    const lower = scopes.map((s) => s.toLowerCase());
    const routineScopes = lower.filter((s) => !RESERVED_SCOPES.includes(s));
    const known = new Set(routineNames.map((n) => n.toLowerCase()));
    const isLife = lower.includes(LIFE) || routineScopes.length === 0;
    return {
        isLife,
        isPublic: lower.includes(PUBLIC),
        inActiveRoutine: routineScopes.includes(activeRoutineName.toLowerCase()),
        needsRoutine: !isLife && routineScopes.every((s) => !known.has(s)),
    };
}

/** Scopes after switching a memo between Life and the active routine; `public` and other routines are kept. */
export function switchScope(scopes: string[], toLife: boolean, activeRoutineName: string): string[] {
    const active = activeRoutineName.toLowerCase();
    const kept = scopes.filter((s) => s.toLowerCase() !== LIFE && s.toLowerCase() !== active);
    return toLife ? [LIFE, ...kept] : [...kept, activeRoutineName];
}

/** Scopes after "Move to <routine>": unknown routine names are replaced by the target routine. */
export function moveToRoutine(scopes: string[], routineNames: string[], target: string): string[] {
    const known = new Set(routineNames.map((n) => n.toLowerCase()));
    const kept = scopes.filter((s) => RESERVED_SCOPES.includes(s.toLowerCase()) || known.has(s.toLowerCase()));
    return kept.some((s) => s.toLowerCase() === target.toLowerCase()) ? kept : [...kept, target];
}

const FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

/** Splits a note into its frontmatter block (byte-exact, closing line included) and its body. */
export function splitFrontmatter(text: string): { frontmatter: string; body: string } {
    const m = FRONTMATTER_RE.exec(text);
    return m ? { frontmatter: m[0], body: text.slice(m[0].length) } : { frontmatter: '', body: text };
}

/** A file name Obsidian accepts and links can reach: no path separators, link syntax or reserved characters. */
export function safeNoteName(name: string): string {
    const clean = name.replace(/\[public\]/gi, '').replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim();
    return clean.slice(0, 120).trim() || 'Untitled memo';
}

/** `[[target#heading|alias]]` inner text → the link path and the text to show. */
export function parseWikiLink(inner: string): { target: string; label: string } {
    const [left, alias] = inner.split('|');
    const target = (left ?? '').split('#')[0]!.trim();
    return { target, label: (alias ?? left ?? '').trim() || target };
}

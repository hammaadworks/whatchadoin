/** Vault paths, shared by the Obsidian plugin (obsidian-plugin/agentVault.ts, main.ts) and the app. Pure, no Obsidian imports. */

/** A vault-relative path without escaping the vault, or null. `md` = must be a Markdown note. */
export function cleanVaultPath(input: unknown, md = true): string | null {
    if (typeof input !== 'string') return null;
    const p = input.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '').trim();
    if (!p || p.split('/').some((s) => s === '..' || s === '.' || !s.trim())) return null;
    if (md && !p.toLowerCase().endsWith('.md')) return null;
    return p;
}

/** Case and Unicode form folded: "Raw" and "raw" (and "RAW/x.md" on case-insensitive macOS) are the same folder. */
export const foldPath = (p: string) => p.trim().normalize('NFC').toLowerCase().replace(/^\/+|\/+$/g, '');

/** Is `path` in a read-only folder? Compared folded, so no spelling of the folder name slips past. */
export const inReadOnly = (path: string, folders: string[]) => folders.some((f) => f.trim() && isInside(foldPath(path), foldPath(f)));

export const isInside = (path: string, folder: string): boolean => {
    const f = folder.replace(/^\/+|\/+$/g, '');
    return f === '' || path === f || path.startsWith(`${f}/`);
};


/**
 * Public Mode keeps the journal out of the vault tools (D108, D131): is `path` (as the model wrote it: any case, a
 * leading "/", backslashes) inside the journal folder? Folded the same way as the check that guards writes.
 */
export function inJournal(path: unknown, journalFolder: string | null | undefined): boolean {
    if (!journalFolder || typeof path !== 'string') return false;
    const clean = cleanVaultPath(path, false);
    return clean !== null && isInside(foldPath(clean), foldPath(journalFolder));
}

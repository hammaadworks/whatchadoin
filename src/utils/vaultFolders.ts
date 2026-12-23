/**
 * whatchadoin's own folders in the vault (D146): one `whatchadoin/` folder holding `ai`, `memo` and `journal`, each
 * path set per user in the plugin's settings. Pure, shared by the Obsidian plugin, the app and the MCP server, so all
 * three resolve the same folder from the same data.json.
 */

export type VaultFolderKind = 'ai' | 'memo' | 'journal';

/** The defaults for a new install. */
export const VAULT_FOLDERS: Readonly<Record<VaultFolderKind, string>> = { ai: 'whatchadoin/ai', memo: 'whatchadoin/memo', journal: 'whatchadoin/journal' };

/** The defaults before D146: an install that already uses one of these keeps it. */
export const LEGACY_VAULT_FOLDERS: Readonly<Record<VaultFolderKind, string>> = { ai: 'whatchadoin_ai', memo: 'whatchadoin_memo', journal: 'whatchadoin_journal' };

/**
 * The web app's AI memo folder (a JSON memo folder, no vault): a flat name, never a path. "Move memos to the vault"
 * puts its memos in the vault's AI folder, not under the memo folder (D148).
 */
export const WEB_AI_FOLDER = 'whatchadoin_ai';

/** Where a web life memo in JSON folder path `sub` goes in the vault: the AI folder for the web AI folder, else the memo folder. */
export function vaultPlaceOf(sub: string): { base: 'memo' | 'ai'; subfolder: string } {
    if (sub === WEB_AI_FOLDER || sub.startsWith(`${WEB_AI_FOLDER}/`)) return { base: 'ai', subfolder: sub.slice(WEB_AI_FOLDER.length + 1) };
    return { base: 'memo', subfolder: sub };
}

/** The plugin's data.json key for each folder. */
export const FOLDER_SETTING = { ai: 'aiFolder', memo: 'memoFolder', journal: 'journalFolder' } as const satisfies Record<VaultFolderKind, string>;
export type FolderSettingKey = (typeof FOLDER_SETTING)[VaultFolderKind];
export const FOLDER_KINDS = Object.keys(FOLDER_SETTING) as VaultFolderKind[];

/** A vault-relative folder from a setting, never escaping the vault: '.', '..' or an empty result give `fallback`. */
export function cleanVaultFolder(input: unknown, fallback: string): string {
    const p = (typeof input === 'string' ? input : '').trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/^\/+|\/+$/g, '');
    return !p || p.split('/').some((s) => s === '..' || s === '.') ? fallback : p;
}

const isSet = (v: unknown) => typeof v === 'string' && v.trim() !== '';

/**
 * Where a folder is for this install: the saved setting (cleaned; an unsafe value gives the default), else the old
 * default when that folder already exists in the vault (an install from before D146 keeps working, nothing moves
 * under the user), else the new default. `exists` answers for a vault-relative folder path.
 */
export function resolveVaultFolder(saved: Record<string, unknown> | null | undefined, kind: VaultFolderKind, exists: (folder: string) => boolean): string {
    const v = saved?.[FOLDER_SETTING[kind]];
    if (isSet(v)) return cleanVaultFolder(v, VAULT_FOLDERS[kind]);
    return exists(LEGACY_VAULT_FOLDERS[kind]) ? LEGACY_VAULT_FOLDERS[kind] : VAULT_FOLDERS[kind];
}

/**
 * The plugin's first load after D146: for each folder setting absent from data.json whose old default folder exists,
 * that old path, to be written explicitly into the settings (so the MCP and a later load agree for good).
 */
export function legacyFolderPins(saved: Record<string, unknown> | null | undefined, exists: (folder: string) => boolean): Partial<Record<FolderSettingKey, string>> {
    const out: Partial<Record<FolderSettingKey, string>> = {};
    for (const kind of FOLDER_KINDS) {
        if (!isSet(saved?.[FOLDER_SETTING[kind]]) && exists(LEGACY_VAULT_FOLDERS[kind])) out[FOLDER_SETTING[kind]] = LEGACY_VAULT_FOLDERS[kind];
    }
    return out;
}

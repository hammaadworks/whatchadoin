/**
 * whatchadoin_ai's note writes inside the vault, enforced here in the plugin (not in the prompt): D19-D21, D43.
 * - Safe mode (default): writes only inside the AI folder. A change to any other note is refused and written as a
 *   proposal file in `<aiFolder>/Proposals/` instead.
 * - Direct mode: notes may be changed; every change outside the AI folder gets a record in `<aiFolder>/changes/<id>.json`
 *   (earlier and later text) and a line in `<aiFolder>/Change log.md`, so it can be undone (refused if the note changed since).
 * - Read-only folders (his vault: raw) are never written, in either mode.
 * No Obsidian imports: the plugin passes a VaultIO, tests pass an in-memory one.
 */

export type AgentMode = 'safe' | 'direct';
export interface AgentRules { mode: AgentMode; aiFolder: string; readOnlyFolders: string[] }

export interface VaultIO {
    exists(path: string): boolean;
    read(path: string): Promise<string>;
    /** Creates or replaces the file (parent folders made as needed). */
    write(path: string, text: string): Promise<void>;
    trash(path: string): Promise<void>;
    rename(from: string, to: string): Promise<void>;
    /** Removes the whatchadoin-memo key from the note's frontmatter. */
    unlinkMemo(path: string): Promise<void>;
    now(): Date;
    newId(): string;
}

export interface WriteRequest { path: string; why?: string; text?: string; create?: boolean; rename?: string; unlinkMemo?: boolean }
export interface WriteResult { status: 'applied' | 'proposed' | 'refused'; path: string; changeId?: string; proposal?: string; message: string }
interface ChangeRecord { id: string; at: string; why: string; path: string; before: string | null; after: string | null; renamedFrom?: string; undoneAt?: string }

export { cleanVaultPath, foldPath, inReadOnly, isInside } from '../src/utils/vaultPath';
import { cleanVaultPath, inReadOnly, isInside } from '../src/utils/vaultPath';

const safeName = (s: string) => (s.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Note');
const dirOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/i, '');
const join = (...parts: string[]) => parts.filter(Boolean).join('/');
const two = (n: number) => String(n).padStart(2, '0');
const stampOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}`;
const fence = (text: string) => { const f = text.includes('```') ? '````' : '```'; return `${f}markdown\n${text}\n${f}`; };

export class NoteWriteEngine {
    constructor(private io: VaultIO, private rules: () => AgentRules) {}

    private readOnly(path: string) { return inReadOnly(path, this.rules().readOnlyFolders); }

    private unique(path: string): string {
        if (!this.io.exists(path)) return path;
        const dir = dirOf(path), base = baseOf(path);
        for (let i = 2; ; i++) { const p = join(dir, `${base} ${i}.md`); if (!this.io.exists(p)) return p; }
    }

    /** A new note in the AI folder (always allowed): captures, and memos made in Safe mode. */
    async capture(title: string, text: string, frontmatter = ''): Promise<string> {
        const path = this.unique(join(this.rules().aiFolder, `${safeName(title)}.md`));
        await this.io.write(path, frontmatter + text);
        return path;
    }

    async write(req: WriteRequest): Promise<WriteResult> {
        const {mode, aiFolder} = this.rules();
        let path = cleanVaultPath(req.path);
        if (!path) return {status: 'refused', path: String(req.path), message: 'That is not a vault note path (vault-relative, ending in .md).'};
        if (this.readOnly(path)) return {status: 'refused', path, message: `"${path}" is in a read-only folder; nothing was written or proposed.`};
        const why = (req.why || '').trim() || 'no reason given';
        if (req.create) {
            if (mode === 'safe' && !isInside(path, aiFolder)) path = join(aiFolder, `${baseOf(path)}.md`);
            path = this.unique(path);
            await this.io.write(path, req.text ?? '');
            return {status: 'applied', path, message: `Created "${path}".`};
        }
        if (!this.io.exists(path)) return {status: 'refused', path, message: `"${path}" does not exist.`};
        const target = req.rename ? cleanVaultPath(join(dirOf(path), `${safeName(req.rename)}.md`)) : null;
        if (req.rename && (!target || this.readOnly(target))) return {status: 'refused', path, message: 'That new name is not allowed.'};
        if (target && target !== path && this.io.exists(target)) return {status: 'refused', path, message: `A note named "${baseOf(target)}" already exists there.`};
        const inside = isInside(path, aiFolder);

        if (!inside && mode === 'safe') {
            const change = req.unlinkMemo ? 'Stop treating this note as a whatchadoin memo (remove its `whatchadoin-memo` key).'
                : req.rename ? `Rename it to "${baseOf(target!)}".`
                : `Replace the whole note with:\n\n${fence(req.text ?? '')}`;
            const proposal = this.unique(join(aiFolder, 'Proposals', `${stampOf(this.io.now())} ${baseOf(path)}.md`));
            await this.io.write(proposal, `# Proposal for [[${path.replace(/\.md$/i, '')}]]\n\nWhy: ${why}\n\n## Change\n\n${change}\n`);
            return {status: 'proposed', path, proposal, message: `Safe mode: "${path}" was not changed. I wrote a proposal for you to apply: ${proposal}.`};
        }

        const before = await this.io.read(path);
        let now = path;
        if (req.unlinkMemo) await this.io.unlinkMemo(path);
        if (req.text !== undefined && !req.unlinkMemo) await this.io.write(path, req.text);
        if (target && target !== path) { await this.io.rename(path, target); now = target; }
        const after = await this.io.read(now);
        if (inside) return {status: 'applied', path: now, message: `Updated "${now}".`};

        const id = this.io.newId().replace(/[^a-z0-9]/gi, '').slice(0, 8).toLowerCase();
        const rec: ChangeRecord = {id, at: this.io.now().toISOString(), why, path: now, before, after, ...(now !== path ? {renamedFrom: path} : {})};
        await this.io.write(join(aiFolder, 'changes', `${id}.json`), JSON.stringify(rec, null, 2));
        await this.logLine(`- ${stampOf(this.io.now())} · ${req.unlinkMemo ? 'Unlinked memo' : now !== path ? 'Renamed' : 'Edited'} [[${now.replace(/\.md$/i, '')}]] · ${why} · change \`${id}\``);
        return {status: 'applied', path: now, changeId: id, message: `Changed "${now}" (change ${id}; Undo available).`};
    }

    async undo(changeId: unknown): Promise<string> {
        const id = typeof changeId === 'string' ? changeId.replace(/[^a-z0-9]/gi, '') : '';
        const file = join(this.rules().aiFolder, 'changes', `${id}.json`);
        if (!id || !this.io.exists(file)) return `No change ${id || '(none)'} in the change log.`;
        const rec = JSON.parse(await this.io.read(file)) as ChangeRecord;
        if (rec.undoneAt) return `Change ${id} was already undone.`;
        const current = this.io.exists(rec.path) ? await this.io.read(rec.path) : null;
        if (current !== rec.after) return `Not undone: "${rec.path}" changed since change ${id}.`;
        if (rec.renamedFrom) {
            if (this.io.exists(rec.renamedFrom)) return `Not undone: "${rec.renamedFrom}" exists again.`;
            await this.io.rename(rec.path, rec.renamedFrom);
            if (rec.before !== null && rec.before !== rec.after) await this.io.write(rec.renamedFrom, rec.before);
        } else if (rec.before === null) await this.io.trash(rec.path);
        else await this.io.write(rec.path, rec.before);
        await this.io.write(file, JSON.stringify({...rec, undoneAt: this.io.now().toISOString()}, null, 2));
        await this.logLine(`- ${stampOf(this.io.now())} · Undid change \`${id}\``);
        return `Undid change ${id}.`;
    }

    private async logLine(line: string) {
        const log = join(this.rules().aiFolder, 'Change log.md');
        const head = '# whatchadoin_ai change log\n\nNewest first. Undo a change from whatchadoin_ai ("undo change <id>").\n\n';
        const old = this.io.exists(log) ? (await this.io.read(log)).replace(head, '') : '';
        await this.io.write(log, `${head}${line}\n${old}`);
    }
}

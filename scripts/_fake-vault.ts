// Tests only: loads the REAL Obsidian plugin class (obsidian-plugin/main.ts) on an in-memory vault.
import { registerHooks } from 'node:module';
// `obsidian` (types + runtime only inside Obsidian) → the small stub in scripts/_obsidian-stub.ts
registerHooks({ resolve: (specifier, context, next) => (specifier === 'obsidian' ? { url: new URL('./_obsidian-stub.ts', import.meta.url).href, shortCircuit: true } : next(specifier, context)) });

/**
 * `notes`: indexed vault files (Markdown and others). `hidden`: files only the adapter sees, like Obsidian's config
 * folder (`.obsidian/daily-notes.json`), which the vault index never lists.
 */
export async function loadPlugin(notes: Record<string, { text: string; mtime?: number; memo?: string[] }>, settings: Record<string, unknown> = {}, hidden: Record<string, string> = {},
    opts: { caseInsensitive?: boolean; configDir?: string } = {}) {
    const { TFile, TFolder } = await import('obsidian' as string) as any;
    const files = new Map<string, any>();
    const folders = new Map<string, any>([['', new TFolder('')]]);
    const folderOf = (path: string): any => {
        if (folders.has(path)) return folders.get(path);
        const f = new TFolder(path);
        folders.set(path, f);
        const parent = folderOf(path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
        parent.children.push(f); f.parent = parent;
        return f;
    };
    const texts = new Map<string, string>();
    const memos = new Map<string, string[]>();
    const raw = new Map<string, string>(Object.entries(hidden));
    let clock = 1000;
    const addFile = (path: string, text: string, mtime?: number) => {
        if (files.has(path) || folders.has(path)) throw new Error(`File already exists: ${path}`);
        const f = new TFile(path, mtime ?? ++clock);
        files.set(path, f); texts.set(path, text);
        const parent = folderOf(path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
        parent.children.push(f); f.parent = parent;
        return f;
    };
    for (const [path, n] of Object.entries(notes)) {
        addFile(path, n.text, n.mtime ?? 0);
        if (n.memo) memos.set(path, n.memo);
    }
    /** Headings as Obsidian's metadata cache lists them (`## x` → {level 2, heading 'x'}), outside code fences. */
    const headingsOf = (text: string) => {
        const out: Array<{ level: number; heading: string }> = [];
        let fence = false;
        for (const line of text.split('\n')) {
            if (/^\s{0,3}(```|~~~)/.test(line)) { fence = !fence; continue; }
            const m = !fence && /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
            if (m) out.push({ level: m[1]!.length, heading: m[2]! });
        }
        return out;
    };
    const writes: string[] = [];
    const same = (a: string, b: string) => (opts.caseInsensitive ? a.toLowerCase() === b.toLowerCase() : a === b);
    /** The stored path a disk path names (case folded when the file system ignores case), or undefined. */
    const diskKey = (p: string) => [...raw.keys(), ...files.keys(), ...folders.keys()].find((k) => k && same(k, p));
    const app = {
        vault: {
            configDir: opts.configDir ?? '.obsidian',
            getMarkdownFiles: () => [...files.values()].filter(f => f.extension === 'md'),
            getAbstractFileByPath: (p: string) => files.get(p) ?? (p && folders.get(p)) ?? null,
            getRoot: () => folders.get(''),
            cachedRead: async (f: any) => texts.get(f.path)!,
            read: async (f: any) => texts.get(f.path)!,
            getAllLoadedFiles: () => [...files.values(), ...folders.values()],
            create: async (p: string, text: string) => {
                if (diskKey(p)) throw new Error(`File already exists: ${p}`); // Obsidian refuses to create over a file on disk
                const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
                if (dir && !folders.has(dir)) throw new Error(`Folder does not exist: ${dir}`); // as Obsidian: create the folder first
                writes.push(p);
                return addFile(p, text);
            },
            modify: async (f: any, text: string) => { writes.push(f.path); texts.set(f.path, text); f.stat.mtime = ++clock; },
            process: async (f: any, fn: (data: string) => string) => { const next = fn(texts.get(f.path)!); writes.push(f.path); texts.set(f.path, next); f.stat.mtime = ++clock; return next; },
            createFolder: async (p: string) => {
                if (folders.has(p) || files.has(p)) throw new Error(`Folder already exists: ${p}`);
                const parent = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
                if (parent && !folders.has(parent)) throw new Error(`Parent folder does not exist: ${parent}`);
                folderOf(p);
            },
            // the file system under the index: `hidden` files exist on disk only (like a note iCloud just delivered);
            // `caseInsensitive` = macOS / iOS, where "Daily/X.md" and "daily/x.md" are one file
            adapter: {
                exists: async (p: string) => !!diskKey(p) || [...raw.keys()].some((k) => same(k.slice(0, p.length + 1), `${p}/`)), // a folder holding disk-only files exists too
                read: async (p: string) => { const k = diskKey(p); const t = k ? raw.get(k) ?? texts.get(k) : undefined; if (t === undefined) throw new Error(`ENOENT ${p}`); return t; },
                write: async (p: string, text: string) => { const k = diskKey(p) ?? p; writes.push(k); if (texts.has(k)) texts.set(k, text); else raw.set(k, text); },
                // files directly in a folder ('/' or '' = the vault root), on disk: indexed and disk-only alike
                list: async (dir: string) => {
                    const d = dir === '/' ? '' : dir;
                    const inDir = (k: string) => (k.includes('/') ? k.slice(0, k.lastIndexOf('/')) : '') === d;
                    return { files: [...new Set([...texts.keys(), ...raw.keys()])].filter(inDir), folders: [...folders.keys()].filter((k) => k && inDir(k)) };
                },
            },
        },
        fileManager: {
            /** Moves a note or a whole folder (Obsidian also updates links to the moved notes; not modelled here). */
            renameFile: async (node: any, to: string) => {
                if (diskKey(to)) throw new Error(`Destination file already exists: ${to}`);
                const from = node.path;
                const moved = (p: string) => (p === from ? to : p.startsWith(`${from}/`) ? to + p.slice(from.length) : null);
                for (const [p, f] of [...files.entries()]) {
                    const n = moved(p);
                    if (n === null) continue;
                    f.parent.children.splice(f.parent.children.indexOf(f), 1);
                    files.delete(p); const t = texts.get(p)!; texts.delete(p);
                    const m = memos.get(p); memos.delete(p);
                    addFile(n, t, f.stat.mtime); if (m) memos.set(n, m);
                }
                for (const p of [...folders.keys()].filter((k) => k && moved(k) !== null).sort((a, b) => b.length - a.length)) {
                    const f = folders.get(p); f.parent.children.splice(f.parent.children.indexOf(f), 1); folders.delete(p);
                }
                if (node instanceof TFolder) folderOf(to);
                writes.push(to);
            },
        },
        metadataCache: {
            getFileCache: (f: any) => {
                const t = texts.get(f.path);
                return { ...(memos.has(f.path) ? { frontmatter: { 'whatchadoin-memo': memos.get(f.path) } } : {}), ...(t !== undefined && f.extension === 'md' ? { headings: headingsOf(t) } : {}) };
            },
            resolvedLinks: {} as Record<string, Record<string, number>>,
            getFirstLinkpathDest: (link: string) => files.get(link) ?? files.get(`${link}.md`) ?? [...files.values()].find(f => f.basename === link || f.path === link) ?? null,
        },
    };
    const { default: WhatchadoinPlugin } = await import('../obsidian-plugin/main.ts');
    const plugin = new (WhatchadoinPlugin as any)(app, {});
    plugin.settings = { ...plugin.settings, ...settings };
    plugin.saveSettings = async () => {};
    /** A vault file's current text (undefined when absent). */
    const text = (p: string) => texts.get(p);
    /** A file only on disk (not indexed): its text. */
    const disk = (p: string) => raw.get(p);
    return { plugin, app, text, disk, writes, folders };
}

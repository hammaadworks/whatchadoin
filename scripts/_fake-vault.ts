// Tests only: loads the REAL Obsidian plugin class (obsidian-plugin/main.ts) on an in-memory vault.
import { registerHooks } from 'node:module';
// `obsidian` (types + runtime only inside Obsidian) → the small stub in scripts/_obsidian-stub.ts
registerHooks({ resolve: (specifier, context, next) => (specifier === 'obsidian' ? { url: new URL('./_obsidian-stub.ts', import.meta.url).href, shortCircuit: true } : next(specifier, context)) });

export async function loadPlugin(notes: Record<string, { text: string; mtime?: number; memo?: string[] }>, settings: Record<string, unknown> = {}) {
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
    for (const [path, n] of Object.entries(notes)) {
        const f = new TFile(path, n.mtime ?? 0);
        files.set(path, f); texts.set(path, n.text);
        if (n.memo) memos.set(path, n.memo);
        const parent = folderOf(path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
        parent.children.push(f); f.parent = parent;
    }
    const app = {
        vault: {
            getMarkdownFiles: () => [...files.values()].filter(f => f.extension === 'md'),
            getAbstractFileByPath: (p: string) => files.get(p) ?? (p && folders.get(p)) ?? null,
            getRoot: () => folders.get(''),
            cachedRead: async (f: any) => texts.get(f.path)!,
            read: async (f: any) => texts.get(f.path)!,
            getAllLoadedFiles: () => [...files.values(), ...folders.values()],
        },
        metadataCache: {
            getFileCache: (f: any) => (memos.has(f.path) ? { frontmatter: { 'whatchadoin-memo': memos.get(f.path) } } : {}),
            resolvedLinks: {} as Record<string, Record<string, number>>,
            getFirstLinkpathDest: (link: string) => [...files.values()].find(f => f.basename === link) ?? null,
        },
    };
    const { default: WhatchadoinPlugin } = await import('../obsidian-plugin/main.ts');
    const plugin = new (WhatchadoinPlugin as any)(app, {});
    plugin.settings = { ...plugin.settings, ...settings };
    plugin.saveSettings = async () => {};
    return { plugin, app };
}

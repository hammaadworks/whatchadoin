// Tests only: the bits of the `obsidian` module the plugin (obsidian-plugin/main.ts) touches at load time, so its real
// methods can run under tsx against an in-memory vault (scripts/_obsidian-hook.mjs points `obsidian` here).
export class TAbstractFile { path = ''; name = ''; parent: TFolder | null = null; }
export class TFile extends TAbstractFile {
    basename = ''; extension = 'md'; stat = { mtime: 0, ctime: 0, size: 0 };
    constructor(path: string, mtime = 0) { super(); this.path = path; this.name = path.split('/').pop()!; this.basename = this.name.replace(/\.md$/, ''); this.extension = this.name.split('.').pop()!; this.stat.mtime = mtime; }
}
export class TFolder extends TAbstractFile {
    children: TAbstractFile[] = [];
    constructor(path: string) { super(); this.path = path; this.name = path.split('/').pop() || ''; }
}
export class Plugin { app: any; manifest: any; constructor(app: any, manifest: any) { this.app = app; this.manifest = manifest; } }
export class PluginSettingTab { app: any; containerEl: any = { isConnected: false }; constructor(app: any) { this.app = app; } }
export class ItemView { constructor(public leaf: any) {} }
export class FuzzySuggestModal { constructor(public app: any) {} }
export class MarkdownView {}
export class WorkspaceLeaf {}
export class App {}
export class Setting {}
export class Notice { constructor(_m: string) {} }
export const normalizePath = (p: string) => p.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
export const requestUrl = async () => { throw new Error('no network in tests'); };
// Obsidian bundles moment.js and exports it; the tests use the same package (the obsidian types depend on it).
export { default as moment } from '../obsidian-plugin/node_modules/moment/moment.js';

// Shared by scripts/verify-*.ts: a pass counter and an in-memory browser, so app code runs under tsx without a DOM.

let passed = 0;
export const ok = (label: string) => { passed++; console.log(`   ok  ${label}`); };
export const passedCount = () => passed;

/**
 * Installs in-memory localStorage, window, document and CustomEvent on globalThis and returns the storage map.
 * `host` becomes window.__WHATCHADOIN_HOST__ as given (getters kept). Pass `window` to supply your own (e.g. an EventTarget).
 */
export function fakeBrowser(opts: { host?: object; window?: object } = {}): Map<string, string> {
    const mem = new Map<string, string>();
    const g = globalThis as any;
    g.localStorage = {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => { mem.set(k, String(v)); },
        removeItem: (k: string) => { mem.delete(k); },
        key: (i: number) => [...mem.keys()][i] ?? null,
        get length() { return mem.size; },
    };
    if (opts.window) { g.window = opts.window; return mem; } // caller's window keeps Node's real EventTarget/CustomEvent
    g.window = {
        location: { hostname: 'plugin.invalid' },
        __WHATCHADOIN_HOST__: opts.host,
        addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
    };
    g.document = { addEventListener() {}, visibilityState: 'hidden' };
    g.CustomEvent = class { constructor(public type: string, public init?: unknown) {} };
    return mem;
}

/** WebMCP is there for real (the browser's own navigator.modelContext, no polyfill) and this is the web app, not the Obsidian plugin (D14, D124). */
export const browserHasWebMCP = (): boolean =>
    typeof navigator !== 'undefined' && 'modelContext' in navigator && !(window as unknown as {__WHATCHADOIN_HOST__?: unknown}).__WHATCHADOIN_HOST__;

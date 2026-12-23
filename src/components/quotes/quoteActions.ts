/**
 * The Quotes UI writes through the shared quote tools (one contract with the MCP and whatchadoin_ai, D76b, D134), and
 * every write gets an Undo that puts back only what it changed (features/ai/stateUndo), so a later edit stays.
 */
import {storageManager} from '../../services/storageManager';
import {applyTool} from '../../services/sharedTools';
import type {SharedToolName} from '../../tools';
import type {ToolResult} from '../../tools/common';
import {diffState, revertChanges} from '../../features/ai/stateUndo';
import {toast} from '../../utils/toast';
import type {QuoteDraft} from './QuoteForm';
import {normName} from '../../utils/lookup';

/** Runs a quote tool; shows its message with an Undo (or the refusal). Returns the result, or undefined on a refusal. */
export function quoteAction(name: SharedToolName, inputs: Record<string, unknown>, label?: string): ToolResult | undefined {
    const before = storageManager.getState();
    let result: ToolResult;
    try {
        result = applyTool(name, inputs);
    } catch (err) {
        toast(err instanceof Error ? err.message : String(err));
        return undefined;
    }
    const changes = diffState(before, storageManager.getState());
    if (!changes.length) return result;
    toast(label ?? String(result.message ?? 'Saved.'), () => {
        const {state, conflicts} = revertChanges(storageManager.getState(), changes);
        storageManager.updateState(() => state);
        if (conflicts) toast(`Undone, except ${conflicts} part${conflicts > 1 ? 's' : ''} changed since.`);
    });
    return result;
}

/** "From" in the Gist: which quotes the day's pick comes from. A per-device choice (localStorage, not the file). */
const FROM_KEY = 'wcd:quote-from';
export function readQuoteFrom(): string {
    try { return localStorage.getItem(FROM_KEY) || 'all'; } catch { return 'all'; }
}
export function writeQuoteFrom(v: string): void {
    try { localStorage.setItem(FROM_KEY, v); } catch { /* private mode: the choice lasts this visit only */ }
}

/** add_quote's inputs from the form: a new collection by name (the tool creates it), else the picked id. */
export const addInputs = (d: QuoteDraft, publicView: boolean) => ({
    text: d.text, author: d.author,
    ...(d.newCollection ? {collection: d.newCollection} : d.collectionId ? {collectionId: d.collectionId} : {}),
    // Public Mode: starts public so it stays in view (D108), and never dedupes against a private quote (D142)
    ...(publicView ? {isPublic: true, allowDuplicate: true} : {}),
});

/**
 * Saves a quote from a form. In Public Mode the same text among the PUBLIC quotes is the duplicate (a private one is
 * never named); the tool's own dedupe covers everything else.
 */
export function saveQuote(d: QuoteDraft, publicView: boolean, visible: Array<{text: string}>) {
    if (publicView && visible.some(q => normName(q.text) === normName(d.text))) {
        toast('That quote is already saved.');
        return undefined;
    }
    return quoteAction('add_quote', addInputs(d, publicView));
}

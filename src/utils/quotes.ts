/**
 * Quotes with collections (D134): the one model behind the Daily Gist's quote, the Quotes sheet and the quote tools.
 * Pure and node-safe (the MCP loads it). A quote without a `collectionId` is Unsorted; quotes start private (D108).
 */
import type { QuoteCollection, QuoteItem, WhatchadoinState } from '../types/schema.ts';
import { normName } from './lookup.ts';
import { isPublicItem } from './publicItems.ts';

export const UNSORTED = 'Unsorted';
/** The Gist's "From" choice: every quote, or one collection (id), or the Unsorted ones. */
export const ALL_QUOTES = 'all';
export const UNSORTED_ID = 'unsorted';

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** FNV-1a, 32 bit: a stable number for a string on every device and runtime. */
export function hash32(s: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
}

/** Collections as stored: an id and a name each (unknown keys kept), one per id. */
export function sanitizeQuoteCollections(list: unknown): QuoteCollection[] {
    const seen = new Set<string>();
    const out: QuoteCollection[] = [];
    for (const c of Array.isArray(list) ? list : []) {
        if (!isObj(c)) continue;
        const id = str(c.id), name = str(c.name);
        if (!id || !name || seen.has(id)) continue;
        seen.add(id);
        const { color, ...rest } = c;
        out.push({ ...rest, id, name, ...(str(color) ? { color: str(color) } : {}) } as QuoteCollection);
    }
    return out;
}

/**
 * Quotes as stored. Old shapes load too: `{id, text}`, `{quote}` or a plain string becomes an Unsorted, private quote. A quote
 * whose collection is gone is Unsorted. Unknown keys are kept, so a newer build's field survives an older reader.
 */
export function sanitizeQuotes(list: unknown, collections: QuoteCollection[]): QuoteItem[] {
    const known = new Set(collections.map((c) => c.id));
    const seen = new Set<string>();
    const out: QuoteItem[] = [];
    for (const item of Array.isArray(list) ? list : []) {
        // a plain string (a hand-written list) is a quote too
        const q: Raw | null = typeof item === 'string' ? { text: item } : isObj(item) ? item : null;
        if (!q) continue;
        const text = str(q.text) || str(q.quote);
        if (!text) continue;
        // a numeric id stays (as text); an id-less quote gets one from its text, so every load names it the same
        const given = typeof q.id === 'number' && Number.isFinite(q.id) ? String(q.id) : str(q.id);
        let id = given || `quote-${hash32(text).toString(36)}`;
        if (seen.has(id)) { if (!given) continue; id = `${id}-${out.length}`; }
        seen.add(id);
        const { quote: _legacy, author, collectionId, isPublic, ...rest } = q;
        out.push({
            ...rest, id, text,
            ...(str(author) ? { author: str(author) } : {}),
            ...(typeof collectionId === 'string' && known.has(collectionId) ? { collectionId } : {}),
            ...(isPublic === true ? { isPublic: true } : {}),
        } as QuoteItem);
    }
    return out;
}

/** A collection by id, else by name (any case: "life" finds "Life"). */
export function findCollection(collections: QuoteCollection[], ref: unknown): QuoteCollection | undefined {
    const r = str(ref);
    if (!r) return undefined;
    return collections.find((c) => c.id === r) ?? collections.find((c) => normName(c.name) === normName(r));
}

/** "Unsorted" (any case), "" or "none" mean no collection. */
export const meansUnsorted = (ref: unknown) => typeof ref === 'string' && ['', 'unsorted', 'none', UNSORTED_ID].includes(normName(ref));

export const collectionName = (collections: QuoteCollection[], q: QuoteItem) =>
    collections.find((c) => c.id === q.collectionId)?.name ?? UNSORTED;

/** The quotes a "From" choice covers: `all`, `unsorted`, or a collection id. */
export function quotesFrom(quotes: QuoteItem[], from: string = ALL_QUOTES): QuoteItem[] {
    if (!from || from === ALL_QUOTES) return quotes;
    if (from === UNSORTED_ID) return quotes.filter((q) => !q.collectionId);
    return quotes.filter((q) => q.collectionId === from);
}

/**
 * The quote of the day: the same one all day, on every device, for a date and a "From" choice. Rendezvous hashing
 * (the quote with the highest hash of date + choice + id wins), so adding a quote changes the pick only when the new
 * one wins, and the list's order never matters.
 */
export function quoteOfTheDay(quotes: QuoteItem[], date: string, from: string = ALL_QUOTES): QuoteItem | null {
    let best: QuoteItem | null = null, top = -1;
    for (const q of quotesFrom(quotes, from)) {
        const h = hash32(`${date}|${from || ALL_QUOTES}|${q.id}`);
        if (h > top || (h === top && best && q.id < best.id)) { best = q; top = h; }
    }
    return best;
}

/** Public Mode (D134): public quotes only, and only collections that hold one. */
export function publicQuotes(s: Pick<WhatchadoinState, 'quotes' | 'quoteCollections'>) {
    const quotes = (s.quotes ?? []).filter(isPublicItem);
    const used = new Set(quotes.map((q) => q.collectionId));
    return { quotes, quoteCollections: (s.quoteCollections ?? []).filter((c) => used.has(c.id)) };
}

/** Each collection with how many quotes it holds, then Unsorted (when it holds any). */
export function collectionCounts(s: Pick<WhatchadoinState, 'quotes' | 'quoteCollections'>) {
    const count = (id?: string) => s.quotes.filter((q) => (q.collectionId ?? undefined) === id).length;
    const unsorted = count(undefined);
    return [
        ...s.quoteCollections.map((c) => ({ id: c.id, name: c.name, ...(c.color ? { color: c.color } : {}), count: count(c.id) })),
        ...(unsorted ? [{ id: UNSORTED_ID, name: UNSORTED, count: unsorted }] : []),
    ];
}

/** Deleting a collection: its quotes move to Unsorted (default) or go with it. */
export function withoutCollection<S extends Pick<WhatchadoinState, 'quotes' | 'quoteCollections'>>(s: S, id: string, quotes: 'move' | 'delete' = 'move'): S {
    return {
        ...s,
        quoteCollections: s.quoteCollections.filter((c) => c.id !== id),
        quotes: quotes === 'delete'
            ? s.quotes.filter((q) => q.collectionId !== id)
            : s.quotes.map((q) => (q.collectionId === id ? (({ collectionId: _gone, ...rest }) => rest)(q) : q)),
    };
}

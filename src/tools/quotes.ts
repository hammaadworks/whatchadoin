/**
 * Quote tools, written once (D76b, D134): quotes with collections. Used by the MCP, whatchadoin_ai (chat and Talk),
 * WebMCP and the app's own Quotes sheet. A collection is named by id or name (any case); a quote by id or text.
 */
import type { QuoteCollection, QuoteItem, WhatchadoinState } from '../types/schema.ts';
import { ALL_QUOTES, UNSORTED, UNSORTED_ID, collectionCounts, collectionName, findCollection, meansUnsorted, quoteOfTheDay, withoutCollection } from '../utils/quotes.ts';
import { todayYmd } from '../utils/localDate.ts';
import { startsPublic } from '../utils/publicItems.ts';
import { deduped, findExisting, newId, normName, nowIso, type Inputs, type SharedTool, type ToolCtx } from './common.ts';

const textIn = (i: Inputs) => String(i.text ?? i.quote ?? '').trim();
const view = (s: WhatchadoinState, q: QuoteItem) => ({
    id: q.id, text: q.text, ...(q.author ? { author: q.author } : {}),
    collection: collectionName(s.quoteCollections, q), ...(q.collectionId ? { collectionId: q.collectionId } : {}),
    isPublic: Boolean(q.isPublic),
});

/** The quote an edit or delete names: `quoteId`, else the exact text, else the one quote whose text contains it. */
function findQuote(s: WhatchadoinState, i: Inputs): QuoteItem {
    if (i.quoteId) {
        const q = s.quotes.find((x) => x.id === i.quoteId);
        if (!q) throw new Error('Quote not found.');
        return q;
    }
    const want = normName(i.quote ?? i.text);
    if (!want) throw new Error('quoteId or the quote text is required.');
    const exact = s.quotes.find((x) => normName(x.text) === want);
    if (exact) return exact;
    const some = s.quotes.filter((x) => normName(x.text).includes(want));
    if (some.length > 1) throw new Error(`${some.length} quotes contain "${String(i.quote ?? i.text)}"; say more of the text or pass quoteId.`);
    if (!some.length) throw new Error('Quote not found.');
    return some[0]!;
}

/**
 * Where a quote lands. `collectionId` must name an existing collection (an unknown id is refused, never turned into a
 * collection named like the id); a `collection` name finds one in any case, and a new name creates it (the user
 * named it, so "save this to Life" works on the first try). Unsorted words, or neither input, give none.
 */
function resolveCollection(s: WhatchadoinState, i: Inputs, ctx: ToolCtx): { state: WhatchadoinState; id?: string; created?: QuoteCollection } {
    if (i.collectionId !== undefined && i.collectionId !== null) {
        if (meansUnsorted(i.collectionId)) return { state: s };
        const byId = s.quoteCollections.find((c) => c.id === i.collectionId);
        if (!byId) throw new Error(`No quote collection with id "${String(i.collectionId)}". Use read_quote_collections, or pass a collection name.`);
        return { state: s, id: byId.id };
    }
    const ref = i.collection;
    if (ref === undefined || ref === null || meansUnsorted(ref)) return { state: s };
    const hit = findCollection(s.quoteCollections, ref);
    if (hit) return { state: s, id: hit.id };
    const name = String(ref).trim();
    const created: QuoteCollection = { id: ctx.newId?.() ?? crypto.randomUUID(), name };
    return { state: { ...s, quoteCollections: [...s.quoteCollections, created] }, id: created.id, created };
}

/** A collection named by `collectionId` or `collection`/`name`; throws when there is none. */
function existingCollection(s: WhatchadoinState, i: Inputs): QuoteCollection {
    const ref = i.collectionId ?? i.collection ?? i.name;
    const c = findCollection(s.quoteCollections, ref);
    if (!c) throw new Error(ref ? `No quote collection "${String(ref)}".` : 'collectionId or collection name is required.');
    return c;
}

/** The "From" choice for a collection input: all (absent), unsorted, or a collection id. */
function fromChoice(s: WhatchadoinState, ref: unknown): string {
    if (ref === undefined || ref === null || ref === '' || normName(ref) === 'all') return ALL_QUOTES;
    if (meansUnsorted(ref)) return UNSORTED_ID;
    const c = findCollection(s.quoteCollections, ref);
    if (!c) throw new Error(`No quote collection "${String(ref)}".`);
    return c.id;
}

export const quoteTools = {
    read_quotes: (s, i = {}) => {
        const from = fromChoice(s, i.collection ?? i.collectionId);
        const q = normName(i.search);
        const list = s.quotes
            .filter((x) => from === ALL_QUOTES || (from === UNSORTED_ID ? !x.collectionId : x.collectionId === from))
            .filter((x) => !q || normName(x.text).includes(q) || normName(x.author).includes(q));
        return { result: { totalQuotes: list.length, quotes: list.map((x) => view(s, x)), collections: collectionCounts(s) } };
    },

    add_quote: (s, i = {}, ctx = {}) => {
        const text = textIn(i);
        if (!text) throw new Error('text is required.');
        const existing = findExisting(s.quotes, i, (q) => normName(q.text), normName(text));
        if (existing) return { result: deduped('quote', existing.text, view(s, existing)) };
        const { state, id: collectionId, created } = resolveCollection(s, i, ctx);
        const quote: QuoteItem = {
            id: newId(i, ctx), text,
            ...(String(i.author ?? '').trim() ? { author: String(i.author).trim() } : {}),
            ...(collectionId ? { collectionId } : {}),
            ...(startsPublic('quote', i.isPublic) ? { isPublic: true } : {}),
            createdAt: nowIso(ctx),
        };
        const where = created ? `the new collection ${created.name}` : collectionName(state.quoteCollections, quote);
        return { state: { ...state, quotes: [...state.quotes, quote] }, result: { success: true, quote: view(state, quote), message: `Saved the quote to ${where}.` } };
    },

    edit_quote: (s, i = {}, ctx = {}) => {
        const q = findQuote(s, { quoteId: i.quoteId, quote: i.quote });
        let state = s;
        let next: QuoteItem = { ...q };
        if (typeof i.text === 'string') {
            if (!i.text.trim()) throw new Error('A quote cannot be empty.');
            next.text = i.text.trim();
        }
        if (typeof i.author === 'string') {
            const { author: _old, ...rest } = next;
            next = i.author.trim() ? { ...rest, author: i.author.trim() } : rest;
        }
        if (i.collection !== undefined || i.collectionId !== undefined) {
            const r = resolveCollection(state, i, ctx);
            state = r.state;
            const { collectionId: _old, ...rest } = next;
            next = r.id ? { ...rest, collectionId: r.id } : rest;
        }
        if (typeof i.isPublic === 'boolean') {
            const { isPublic: _old, ...rest } = next;
            next = i.isPublic ? { ...rest, isPublic: true } : rest;
        }
        return {
            state: { ...state, quotes: state.quotes.map((x) => (x.id === q.id ? next : x)) },
            result: { success: true, quote: view(state, next), message: 'Quote updated.' },
        };
    },

    delete_quote: (s, i = {}) => {
        const gone = findQuote(s, i);
        return { state: { ...s, quotes: s.quotes.filter((x) => x.id !== gone.id) }, result: { success: true, quote: view(s, gone), message: `Deleted the quote "${gone.text}".` } };
    },

    read_quote_collections: (s) => ({ result: { collections: collectionCounts(s), totalQuotes: s.quotes.length } }),

    /** Adds a collection, or renames / recolours one (found by id, or by its current name). */
    set_quote_collection: (s, i = {}, ctx = {}) => {
        const color = typeof i.color === 'string' ? i.color.trim() : undefined;
        const found = findCollection(s.quoteCollections, i.collectionId ?? i.clientId) ?? findCollection(s.quoteCollections, i.name);
        if (!found) {
            if (i.collectionId && !i.name) throw new Error(`No quote collection "${String(i.collectionId)}".`);
            const name = String(i.newName ?? i.name ?? '').trim();
            if (!name) throw new Error('name is required.');
            if (meansUnsorted(name)) throw new Error(`"${UNSORTED}" is where quotes without a collection sit; pick another name.`);
            const c: QuoteCollection = { id: newId(i, ctx), name, ...(color ? { color } : {}) };
            return { state: { ...s, quoteCollections: [...s.quoteCollections, c] }, result: { success: true, collection: c, message: `Added the quote collection ${name}.` } };
        }
        const newName = typeof i.newName === 'string' ? i.newName.trim() : '';
        if (newName && meansUnsorted(newName)) throw new Error(`"${UNSORTED}" is where quotes without a collection sit; pick another name.`);
        const clash = newName && s.quoteCollections.find((c) => c.id !== found.id && normName(c.name) === normName(newName));
        if (clash) throw new Error(`A quote collection named ${clash.name} already exists.`);
        const { color: _old, ...rest } = found;
        const next: QuoteCollection = { ...(color === '' ? rest : found), ...(newName ? { name: newName } : {}), ...(color ? { color } : {}) };
        if (JSON.stringify(next) === JSON.stringify(found)) return { result: deduped('quote collection', found.name, found) };
        return {
            state: { ...s, quoteCollections: s.quoteCollections.map((c) => (c.id === found.id ? next : c)) },
            result: { success: true, collection: next, message: newName && newName !== found.name ? `Renamed ${found.name} to ${newName}.` : `Updated ${next.name}.` },
        };
    },

    /** Deletes a collection; its quotes move to Unsorted (default) or are deleted with it (`quotes: "delete"`). */
    delete_quote_collection: (s, i = {}) => {
        const c = existingCollection(s, i);
        const mode = i.quotes === 'delete' ? 'delete' : 'move';
        const n = s.quotes.filter((q) => q.collectionId === c.id).length;
        const said = !n ? '' : mode === 'delete' ? ` and its ${n} quote${n === 1 ? '' : 's'}` : `; its ${n} quote${n === 1 ? '' : 's'} moved to ${UNSORTED}`;
        return { state: withoutCollection(s, c.id, mode), result: { success: true, message: `Deleted the collection ${c.name}${said}.` } };
    },

    /** The day's quote: the same one all day on every device (utils/quotes quoteOfTheDay), from all quotes or one collection. */
    quote_of_the_day: (s, i = {}, ctx = {}) => {
        const date = String(i.date || ctx.today || todayYmd());
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('date must be YYYY-MM-DD.');
        const from = fromChoice(s, i.collection ?? i.collectionId);
        const q = quoteOfTheDay(s.quotes, date, from);
        if (!q) return { result: { date, quote: null, message: s.quotes.length ? 'No quotes in that collection yet.' : 'No quotes saved yet.' } };
        return { result: { date, quote: view(s, q), message: `"${q.text}"${q.author ? ` - ${q.author}` : ''}` } };
    },
} satisfies Record<string, SharedTool>;

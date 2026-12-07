/** Quote tools, written once (Phase 4). Shape `{id, text, author?}`. */
import type { WhatchadoinState } from '../types/schema.ts';
import { deduped, findExisting, newId, normName, type SharedTool } from './common.ts';

type Quote = WhatchadoinState['quotes'][number];
const textOf = (q: Quote) => String((q as { text?: string; quote?: string }).text ?? (q as { quote?: string }).quote ?? '');

export const quoteTools = {
    read_quotes: (s) => ({ result: { totalQuotes: s.quotes.length, quotes: s.quotes.map((q) => ({ id: q.id, text: textOf(q), author: (q as { author?: string }).author || undefined })) } }),

    add_quote: (s, i, ctx = {}) => {
        const text = String(i.text ?? i.quote ?? '').trim();
        if (!text) throw new Error('text is required.');
        const existing = findExisting(s.quotes, i, (q) => normName(textOf(q)), normName(text));
        if (existing) return { result: deduped('quote', textOf(existing), existing) };
        const quote = { id: newId(i, ctx), text, ...(i.author ? { author: String(i.author).trim() } : {}) } as Quote;
        return { state: { ...s, quotes: [...s.quotes, quote] }, result: { success: true, quote, message: `Added quote: "${text}"` } };
    },

    delete_quote: (s, i) => {
        const q = normName(i.text ?? i.quote);
        const gone = s.quotes.find((x) => (i.quoteId && x.id === i.quoteId) || (q && normName(textOf(x)).includes(q)));
        if (!gone) throw new Error('Quote not found.');
        return { state: { ...s, quotes: s.quotes.filter((x) => x !== gone) }, result: { success: true, message: `Deleted quote "${textOf(gone)}".` } };
    }
} satisfies Record<string, SharedTool>;

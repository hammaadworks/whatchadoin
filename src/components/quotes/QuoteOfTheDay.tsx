import {useMemo, useState} from 'react';
import {ChevronDown, Library, Plus, Shuffle} from 'lucide-react';
import {useAppState} from '../../hooks/useAppState';
import {ALL_QUOTES, UNSORTED, UNSORTED_ID, publicQuotes, quoteOfTheDay, quotesFrom} from '../../utils/quotes';
import QuoteForm, {type QuoteDraft} from './QuoteForm';
import {readQuoteFrom, saveQuote, writeQuoteFrom} from './quoteActions';
import QuotesSheet from './QuotesSheet';

/**
 * The top of the Daily Gist (D134): the quote of the day (the same one all day, on every device), a shuffle that only
 * changes this screen, "From" (all quotes or one collection, remembered on this device), + to save one, and the
 * Quotes sheet. The only place quotes show.
 */
export default function QuoteOfTheDay({today, publicView = false}: {today: string; publicView?: boolean}) {
    const allQuotes = useAppState(s => s.quotes);
    const allCollections = useAppState(s => s.quoteCollections);
    const {quotes, quoteCollections: collections} = useMemo(
        () => (publicView ? publicQuotes({quotes: allQuotes, quoteCollections: allCollections}) : {quotes: allQuotes, quoteCollections: allCollections}),
        [allQuotes, allCollections, publicView]);
    const [fromPick, setFromPick] = useState(readQuoteFrom);
    const hasUnsorted = quotes.some(q => !q.collectionId);
    // a collection deleted (or hidden by Public Mode), or an emptied Unsorted, falls back to all quotes
    const from = (fromPick === UNSORTED_ID && hasUnsorted) || collections.some(c => c.id === fromPick) ? fromPick : ALL_QUOTES;
    const [shuffled, setShuffled] = useState<string | null>(null);
    const [adding, setAdding] = useState(false);
    const [sheet, setSheet] = useState(false);

    const pool = quotesFrom(quotes, from);
    const daily = quoteOfTheDay(quotes, today, from);
    const shown = (shuffled && pool.find(q => q.id === shuffled)) || daily;
    const author = shown?.author;
    const fromLabel = from === ALL_QUOTES ? 'All quotes' : from === UNSORTED_ID ? UNSORTED : collections.find(c => c.id === from)?.name ?? 'All quotes';

    const shuffle = () => {
        const others = pool.filter(q => q.id !== shown?.id);
        if (others.length) setShuffled(others[Math.floor(Math.random() * others.length)]!.id);
    };
    const choose = (v: string) => { setFromPick(v); writeQuoteFrom(v); setShuffled(null); };
    const save = (d: QuoteDraft) => {
        const r = saveQuote(d, publicView, quotes);
        if (!r) return false;
        const q = r.quote as {id?: string; collectionId?: string} | undefined;
        if (q?.id) {
            // show the new quote now; if "From" would hide it, widen to all
            if (from !== ALL_QUOTES && (from === UNSORTED_ID ? q.collectionId : q.collectionId !== from)) choose(ALL_QUOTES);
            setShuffled(q.id);
        }
        setAdding(false);
        return true;
    };

    return (
        <section className="gist-quote" aria-label="Quote of the day">
            {shown ? (
                <figure className="gist-quote-body">
                    <blockquote>{shown.text}</blockquote>
                    {author && <figcaption>{author}</figcaption>}
                </figure>
            ) : (
                <p className="gist-quote-empty">{quotes.length ? `No quotes in ${fromLabel} yet.` : 'Save a line that moves you. It shows here each day.'}</p>
            )}
            {adding ? (
                <QuoteForm collections={collections} submitLabel="Save quote" onSubmit={save} onCancel={() => setAdding(false)}
                           initial={{collectionId: from !== ALL_QUOTES && from !== UNSORTED_ID ? from : ''}}/>
            ) : (
                <div className="gist-quote-actions">
                    {quotes.length > 0 && (
                        <label className="quote-chip" title="Which quotes the day's quote comes from">
                            <span className="quote-chip-text"><span className="quote-chip-label">From</span> {fromLabel}</span>
                            <ChevronDown size={14} aria-hidden="true"/>
                            <select aria-label="Quote from" value={from} onChange={e => choose(e.target.value)}>
                                <option value={ALL_QUOTES}>All quotes</option>
                                {collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                {hasUnsorted && <option value={UNSORTED_ID}>{UNSORTED}</option>}
                            </select>
                        </label>
                    )}
                    <span className="gist-quote-buttons">
                        {pool.length > 1 && (
                            <button type="button" className="quote-icon" onClick={shuffle} aria-label="Show another quote" title="Show another quote">
                                <Shuffle size={16} aria-hidden="true"/>
                            </button>
                        )}
                        {quotes.length ? (
                            <button type="button" className="quote-icon" onClick={() => setAdding(true)} aria-label="Save a quote" title="Save a quote">
                                <Plus size={18} aria-hidden="true"/>
                            </button>
                        ) : (
                            <button type="button" className="secondary quote-small" onClick={() => setAdding(true)}>
                                <Plus size={15} aria-hidden="true"/> Save a quote
                            </button>
                        )}
                        {quotes.length > 0 && (
                            <button type="button" className="quote-icon" onClick={() => setSheet(true)} aria-label="All quotes" title="All quotes: edit, move, collections">
                                <Library size={16} aria-hidden="true"/>
                            </button>
                        )}
                    </span>
                </div>
            )}
            {sheet && <QuotesSheet onClose={() => setSheet(false)} publicView={publicView}/>}
        </section>
    );
}

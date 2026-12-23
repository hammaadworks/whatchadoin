import {useMemo, useState} from 'react';
import {Pencil, Plus, Search, Trash2} from 'lucide-react';
import BaseModal from '../BaseModal';
import ColorSwatchPicker from '../ColorSwatchPicker';
import {PublicSwitch} from '../PublicSwitch';
import {useAppState} from '../../hooks/useAppState';
import type {QuoteCollection, QuoteItem} from '../../types/schema';
import {UNSORTED, UNSORTED_ID, publicQuotes} from '../../utils/quotes';
import {normName} from '../../utils/lookup';
import QuoteForm, {CollectionPicker} from './QuoteForm';
import {quoteAction, saveQuote} from './quoteActions';

interface Group { id: string; name: string; color?: string; collection?: QuoteCollection; quotes: QuoteItem[]; total: number }

/**
 * The Quotes sheet (D134), opened from the Daily Gist: every quote grouped by collection, search, inline edit, move,
 * Public switch, delete with Undo; collections: add, rename, recolour, delete (move its quotes to Unsorted, or delete
 * them too). Public Mode lists public quotes only and leaves collections alone (they also hold private quotes).
 */
export default function QuotesSheet({onClose, publicView = false}: {onClose: () => void; publicView?: boolean}) {
    const allQuotes = useAppState(s => s.quotes);
    const allCollections = useAppState(s => s.quoteCollections);
    const {quotes, quoteCollections} = useMemo(
        () => (publicView ? publicQuotes({quotes: allQuotes, quoteCollections: allCollections}) : {quotes: allQuotes, quoteCollections: allCollections}),
        [allQuotes, allCollections, publicView]);
    const [query, setQuery] = useState('');
    const [adding, setAdding] = useState<'quote' | 'collection' | null>(null);
    const [newName, setNewName] = useState('');

    const q = normName(query);
    const groups: Group[] = useMemo(() => {
        const hit = (x: QuoteItem) => !q || normName(x.text).includes(q) || normName(x.author).includes(q);
        const of = (id?: string) => quotes.filter(x => (x.collectionId ?? undefined) === id);
        const list: Group[] = quoteCollections.map(c => ({id: c.id, name: c.name, color: c.color, collection: c, quotes: of(c.id).filter(hit), total: of(c.id).length}));
        const unsorted = of(undefined);
        if (unsorted.length) list.push({id: UNSORTED_ID, name: UNSORTED, quotes: unsorted.filter(hit), total: unsorted.length});
        return q ? list.filter(g => g.quotes.length) : list;
    }, [quotes, quoteCollections, q]);

    const addCollection = () => {
        const name = newName.trim();
        if (!name) return;
        if (quoteAction('set_quote_collection', {name})) { setNewName(''); setAdding(null); }
    };

    return (
        <BaseModal title="Quotes" onClose={onClose} maxWidth="560px" bodyClassName="quotes-sheet">
            <div className="quotes-top">
                <div className="quotes-top-actions">
                    <button type="button" className="primary quote-small" onClick={() => setAdding(adding === 'quote' ? null : 'quote')} aria-expanded={adding === 'quote'}>
                        <Plus size={15} aria-hidden="true"/> Quote
                    </button>
                    {!publicView && (
                        <button type="button" className="secondary quote-small" onClick={() => setAdding(adding === 'collection' ? null : 'collection')} aria-expanded={adding === 'collection'}>
                            <Plus size={15} aria-hidden="true"/> Collection
                        </button>
                    )}
                </div>
                {/* after the buttons: the sheet focuses its first control, and a focused search would open the phone keyboard */}
                <label className="quotes-search">
                    <Search size={15} aria-hidden="true"/>
                    <input type="search" value={query} placeholder="Search quotes" aria-label="Search quotes" onChange={e => setQuery(e.target.value)}/>
                </label>
            </div>
            {adding === 'quote' && (
                <QuoteForm collections={quoteCollections} submitLabel="Save quote" onCancel={() => setAdding(null)}
                           onSubmit={d => !!saveQuote(d, publicView, quotes)}/>
            )}
            {adding === 'collection' && (
                <form className="quote-form quote-inline" onSubmit={e => { e.preventDefault(); addCollection(); }}>
                    <input value={newName} autoFocus placeholder="Collection name, e.g. Life" aria-label="New collection name" onChange={e => setNewName(e.target.value)}/>
                    <button type="submit" className="primary quote-small" disabled={!newName.trim()}>Add</button>
                    <button type="button" className="secondary quote-small" onClick={() => setAdding(null)}>Cancel</button>
                </form>
            )}

            {!quotes.length && !quoteCollections.length && (
                <p className="gist-quote-empty">Save a line that moves you. It shows in the Daily Gist each day.</p>
            )}
            {q && !groups.length && <p className="gist-empty">No quote has "{query.trim()}".</p>}

            {groups.map(g => (
                <QuoteGroup key={g.id} group={g} collections={quoteCollections} publicView={publicView} searching={!!q}/>
            ))}
        </BaseModal>
    );
}

function QuoteGroup({group: g, collections, publicView, searching}: {group: Group; collections: QuoteCollection[]; publicView: boolean; searching: boolean}) {
    const [editing, setEditing] = useState(false);
    const [name, setName] = useState(g.name);
    const [color, setColor] = useState(g.color ?? '');
    const [deleting, setDeleting] = useState(false);
    const manage = !!g.collection && !publicView;

    const save = () => {
        if (!name.trim()) return;
        const r = quoteAction('set_quote_collection', {collectionId: g.id, newName: name.trim(), color});
        if (r) setEditing(false);
    };
    const remove = (mode: 'move' | 'delete') => {
        setDeleting(false);
        quoteAction('delete_quote_collection', {collectionId: g.id, quotes: mode});
    };

    return (
        <section className="quote-group" aria-label={`${g.name}, ${g.total} quote${g.total === 1 ? '' : 's'}`}>
            <div className="quote-group-head">
                {editing ? (
                    <form className="quote-coll-edit" onSubmit={e => { e.preventDefault(); save(); }}>
                        <input value={name} autoFocus aria-label="Collection name" onChange={e => setName(e.target.value)}/>
                        <ColorSwatchPicker value={color} onChange={setColor} autoLabel="No colour"/>
                        <span className="quote-form-foot">
                            <button type="button" className="secondary quote-small" onClick={() => { setEditing(false); setName(g.name); setColor(g.color ?? ''); }}>Cancel</button>
                            <button type="submit" className="primary quote-small" disabled={!name.trim()}>Save</button>
                        </span>
                    </form>
                ) : (
                    <>
                        <h3>
                            {g.color && <span className="quote-dot" style={{background: g.color}} aria-hidden="true"/>}
                            <span className="quote-group-name">{g.name}</span>
                            <span className="gist-meta">{searching ? `${g.quotes.length} of ${g.total}` : g.total}</span>
                        </h3>
                        {manage && (
                            <span className="quote-row-actions">
                                <button type="button" className="quote-icon" aria-label={`Rename or recolour ${g.name}`} title="Rename or recolour" onClick={() => setEditing(true)}>
                                    <Pencil size={15} aria-hidden="true"/>
                                </button>
                                <button type="button" className="quote-icon is-danger" aria-label={`Delete the collection ${g.name}`} title="Delete collection" onClick={() => (g.total ? setDeleting(true) : remove('move'))}>
                                    <Trash2 size={15} aria-hidden="true"/>
                                </button>
                            </span>
                        )}
                    </>
                )}
            </div>
            {deleting && (
                <div className="quote-confirm" role="alertdialog" aria-label={`Delete ${g.name}?`}>
                    <p>Delete <strong>{g.name}</strong>? It holds {g.total} quote{g.total === 1 ? '' : 's'}.</p>
                    <div className="quote-confirm-actions">
                        <button type="button" className="primary" autoFocus onClick={() => remove('move')}>Move {g.total} to {UNSORTED}</button>
                        <button type="button" className="secondary is-danger" onClick={() => remove('delete')}>Delete them too</button>
                        <button type="button" className="secondary" onClick={() => setDeleting(false)}>Cancel</button>
                    </div>
                </div>
            )}
            {g.quotes.length ? (
                <ul className="quote-list">
                    {g.quotes.map(x => <QuoteRow key={x.id} quote={x} collections={collections}/>)}
                </ul>
            ) : (
                !searching && <p className="gist-empty">No quotes here yet.</p>
            )}
        </section>
    );
}

function QuoteRow({quote: x, collections}: {quote: QuoteItem; collections: QuoteCollection[]}) {
    const [editing, setEditing] = useState(false);
    if (editing) {
        return (
            <li className="quote-row is-editing">
                <QuoteForm hideCollection collections={collections} submitLabel="Save" initial={{text: x.text, author: x.author ?? ''}}
                           onCancel={() => setEditing(false)}
                           onSubmit={d => {
                               const ok = !!quoteAction('edit_quote', {quoteId: x.id, text: d.text, author: d.author}, 'Quote updated.');
                               if (ok) setEditing(false);
                               return ok;
                           }}/>
            </li>
        );
    }
    return (
        <li className="quote-row">
            <figure className="quote-row-text">
                <blockquote>{x.text}</blockquote>
                {x.author && <figcaption>{x.author}</figcaption>}
            </figure>
            <div className="quote-row-tools">
                <CollectionPicker value={x.collectionId ?? ''} collections={collections} label="Move to collection"
                                  onChange={id => quoteAction('edit_quote', {quoteId: x.id, collectionId: id || UNSORTED})}/>
                <PublicSwitch compact checked={!!x.isPublic} what="quote"
                              onChange={isPublic => quoteAction('edit_quote', {quoteId: x.id, isPublic}, isPublic ? 'Quote is public.' : 'Quote is private.')}/>
                <span className="quote-row-actions">
                    <button type="button" className="quote-icon" aria-label="Edit quote" title="Edit" onClick={() => setEditing(true)}>
                        <Pencil size={15} aria-hidden="true"/>
                    </button>
                    <button type="button" className="quote-icon is-danger" aria-label="Delete quote" title="Delete"
                            onClick={() => quoteAction('delete_quote', {quoteId: x.id}, 'Quote deleted.')}>
                        <Trash2 size={15} aria-hidden="true"/>
                    </button>
                </span>
            </div>
        </li>
    );
}

import {useId, useState} from 'react';
import {ChevronDown} from 'lucide-react';
import type {QuoteCollection} from '../../types/schema';
import {UNSORTED} from '../../utils/quotes';

const NEW = '__new';

/**
 * A real <select> under a readable chip (phones open their native picker): Unsorted, each collection, and, when
 * `allowNew`, "+ New collection". `value` is a collection id, or '' for Unsorted.
 */
export function CollectionPicker({value, collections, onChange, label = 'Collection', allowNew = false, onNew}: {
    value: string;
    collections: QuoteCollection[];
    onChange: (id: string) => void;
    label?: string;
    allowNew?: boolean;
    onNew?: () => void;
}) {
    const current = collections.find(c => c.id === value);
    return (
        <label className="quote-chip" title={label}>
            {current?.color && <span className="quote-dot" style={{background: current.color}} aria-hidden="true"/>}
            <span className="quote-chip-text">{current?.name ?? UNSORTED}</span>
            <ChevronDown size={14} aria-hidden="true"/>
            <select aria-label={label} value={value} onChange={e => (e.target.value === NEW ? onNew?.() : onChange(e.target.value))}>
                <option value="">{UNSORTED}</option>
                {collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                {allowNew && <option value={NEW}>+ New collection</option>}
            </select>
        </label>
    );
}

export interface QuoteDraft {
    text: string;
    author: string;
    /** A collection id, '' for Unsorted. */
    collectionId: string;
    /** A new collection's name (wins over collectionId when set). */
    newCollection: string;
}

/** Text, optional author, and (unless `hideCollection`) a collection picker with "+ New collection". */
export default function QuoteForm({initial, collections, submitLabel, onSubmit, onCancel, hideCollection = false}: {
    initial?: Partial<QuoteDraft>;
    collections: QuoteCollection[];
    submitLabel: string;
    /** Returns true when saved (the form then closes or clears). */
    onSubmit: (draft: QuoteDraft) => boolean;
    onCancel: () => void;
    hideCollection?: boolean;
}) {
    const id = useId();
    const [d, setD] = useState<QuoteDraft>({text: '', author: '', collectionId: '', newCollection: '', ...initial});
    const [naming, setNaming] = useState(false);
    const set = (patch: Partial<QuoteDraft>) => setD(prev => ({...prev, ...patch}));
    const submit = () => {
        if (!d.text.trim() || (naming && !d.newCollection.trim())) return;
        if (onSubmit({...d, newCollection: naming ? d.newCollection.trim() : ''})) {
            setD({text: '', author: '', collectionId: d.collectionId, newCollection: ''});
            setNaming(false);
        }
    };
    return (
        <form className="quote-form" onSubmit={e => { e.preventDefault(); submit(); }}>
            <label className="quote-field" htmlFor={`${id}-text`}>
                <span>Quote</span>
                <textarea id={`${id}-text`} value={d.text} rows={2} autoFocus placeholder="A line that moves you"
                          onChange={e => set({text: e.target.value})}
                          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } }}/>
            </label>
            <label className="quote-field" htmlFor={`${id}-author`}>
                <span>Author <span className="quote-optional">(optional)</span></span>
                <input id={`${id}-author`} value={d.author} placeholder="Who said it" onChange={e => set({author: e.target.value})}/>
            </label>
            {!hideCollection && (naming ? (
                <label className="quote-field" htmlFor={`${id}-coll`}>
                    <span>New collection</span>
                    <span className="quote-new-coll">
                        <input id={`${id}-coll`} value={d.newCollection} autoFocus placeholder="e.g. Life" onChange={e => set({newCollection: e.target.value})}/>
                        <button type="button" className="secondary quote-small" onClick={() => { setNaming(false); set({newCollection: ''}); }}>Choose existing</button>
                    </span>
                </label>
            ) : (
                <div className="quote-field">
                    <span>Collection</span>
                    <CollectionPicker value={d.collectionId} collections={collections} allowNew
                                      onChange={collectionId => set({collectionId})} onNew={() => setNaming(true)}/>
                </div>
            ))}
            <div className="quote-form-foot">
                <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
                <button type="submit" className="primary" disabled={!d.text.trim() || (naming && !d.newCollection.trim())}>{submitLabel}</button>
            </div>
        </form>
    );
}

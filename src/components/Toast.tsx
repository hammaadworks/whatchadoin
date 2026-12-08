import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Pencil} from 'lucide-react';
import type {ToastDetail} from '../utils/toast';

/**
 * One polite live-region message at a time; an Undo or an action keeps it on screen longer (WCAG 2.2.1: user can act in
 * time), and it stays while the ✎ box is open.
 */
export default function Toast() {
    const [item, setItem] = useState<ToastDetail | null>(null);
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState('');
    const [error, setError] = useState<string | null>(null);
    const timer = useRef<number | undefined>(undefined);

    useEffect(() => {
        const onToast = (e: Event) => {
            setItem((e as CustomEvent<ToastDetail>).detail);
            setEditing(false);
            setText('');
            setError(null);
        };
        window.addEventListener('app:toast', onToast);
        return () => window.removeEventListener('app:toast', onToast);
    }, []);

    useEffect(() => {
        window.clearTimeout(timer.current);
        if (!item || editing) return;
        timer.current = window.setTimeout(() => setItem(null), item.undo || item.action || item.input ? 10000 : 4000);
        return () => window.clearTimeout(timer.current);
    }, [item, editing]);

    const close = () => setItem(null);
    // on <body> so it shows above open modals and sheets (an Undo hidden behind a sheet is no Undo)
    return createPortal(
        <div className="toast-region" role="status" aria-live="polite" aria-atomic="true">
            {item && (
                <div className={`toast${item.action || item.input ? ' has-actions' : ''}${editing ? ' is-editing' : ''}`}>
                    <span className="toast-text">{item.message}</span>
                    <button type="button" className="toast-close" aria-label="Dismiss" onClick={close}>×</button>
                    {item.action && !editing && (
                        <button type="button" className="toast-action" title={item.action.title} onClick={() => { close(); item.action!.run(); }}>
                            {item.action.label}
                        </button>
                    )}
                    {item.input && !editing && (
                        <button type="button" className="toast-edit" aria-label={item.input.label} title={item.input.label} onClick={() => setEditing(true)}>
                            <Pencil size={14}/>
                        </button>
                    )}
                    {item.undo && !editing && (
                        <button type="button" className="toast-undo" onClick={() => { item.undo?.(); close(); }}>Undo</button>
                    )}
                    {editing && item.input && (
                        <form className="toast-form" onSubmit={e => {
                            e.preventDefault();
                            const err = item.input!.submit(text);
                            if (err) setError(err); else if (item.input) setEditing(false);
                        }}>
                            <input autoFocus value={text} aria-label={item.input.label} placeholder={item.input.placeholder}
                                   aria-invalid={!!error} aria-describedby={error ? 'toast-error' : undefined}
                                   onChange={e => { setText(e.target.value); setError(null); }}
                                   onKeyDown={e => { if (e.key === 'Escape') setEditing(false); }}/>
                            <button type="submit" className="toast-action" disabled={!text.trim()}>Save</button>
                            {error && <span id="toast-error" className="toast-error">{error}</span>}
                        </form>
                    )}
                </div>
            )}
        </div>,
        document.body
    );
}

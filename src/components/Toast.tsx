import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import type {ToastDetail} from '../utils/toast';

/** One polite live-region message at a time; an Undo keeps it on screen longer (WCAG 2.2.1: user can act in time). */
export default function Toast() {
    const [item, setItem] = useState<ToastDetail | null>(null);
    const timer = useRef<number | undefined>(undefined);

    useEffect(() => {
        const onToast = (e: Event) => {
            const d = (e as CustomEvent<ToastDetail>).detail;
            setItem(d);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setItem(null), d.undo ? 10000 : 4000);
        };
        window.addEventListener('app:toast', onToast);
        return () => {
            window.removeEventListener('app:toast', onToast);
            window.clearTimeout(timer.current);
        };
    }, []);

    // on <body> so it shows above open modals and sheets (an Undo hidden behind a sheet is no Undo)
    return createPortal(
        <div className="toast-region" role="status" aria-live="polite" aria-atomic="true">
            {item && (
                <div className="toast">
                    <span className="toast-text">{item.message}</span>
                    {item.undo && (
                        <button
                            type="button"
                            className="toast-undo"
                            onClick={() => {
                                item.undo?.();
                                setItem(null);
                            }}
                        >
                            Undo
                        </button>
                    )}
                    <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => setItem(null)}>×</button>
                </div>
            )}
        </div>,
        document.body
    );
}

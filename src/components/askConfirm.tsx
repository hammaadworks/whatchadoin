import {createRoot} from 'react-dom/client';
import ConfirmModal, {type ConfirmModalProps} from './ConfirmModal';

type AskConfirmOptions = Omit<ConfirmModalProps, 'onConfirm' | 'onCancel'> & {
    /** An OK-only notice (no Cancel button), e.g. "Import failed". */
    notice?: boolean;
};

/**
 * In-app replacement for window.confirm(), which iOS web views (Obsidian on iPhone) may never show,
 * so a guarded delete would silently do nothing. Resolves true on confirm, false on cancel or close.
 * The one confirm style: panes no longer keep their own ConfirmModal state (2026-12-07, 9 copies).
 */
export function askConfirm({notice, ...options}: AskConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        const root = createRoot(host);
        const done = (value: boolean) => {
            root.unmount();
            host.remove();
            resolve(value);
        };
        root.render(<ConfirmModal {...options} onConfirm={() => done(true)} onCancel={notice ? undefined : () => done(false)}/>);
    });
}

/** Runs `onConfirm` only when the user says yes. */
export function confirmThen({onConfirm, ...options}: AskConfirmOptions & { onConfirm: () => void }): void {
    void askConfirm(options).then(ok => { if (ok) onConfirm(); });
}

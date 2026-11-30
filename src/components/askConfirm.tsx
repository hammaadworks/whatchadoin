import {createRoot} from 'react-dom/client';
import ConfirmModal, {type ConfirmModalProps} from './ConfirmModal';

type AskConfirmOptions = Omit<ConfirmModalProps, 'onConfirm' | 'onCancel'>;

/**
 * In-app replacement for window.confirm(), which iOS web views (Obsidian on iPhone) may never show,
 * so a guarded delete would silently do nothing. Resolves true on confirm, false on cancel or close.
 */
export function askConfirm(options: AskConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        const root = createRoot(host);
        const done = (value: boolean) => {
            root.unmount();
            host.remove();
            resolve(value);
        };
        root.render(<ConfirmModal {...options} onConfirm={() => done(true)} onCancel={() => done(false)}/>);
    });
}

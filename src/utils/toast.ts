import {dispatchAppEvent} from './events';
/** Tiny event bus: any component can say something calm, optionally with an Undo. Rendered by <Toast/>. */
export interface ToastDetail {
    message: string;
    undo?: () => void;
    /** one primary action, e.g. "Log 30m" after a tick (D101) */
    action?: { label: string; title?: string; run: () => void };
    /** ✎: a one-line box; `submit` returns an error to show, or null when done */
    input?: { label: string; placeholder: string; submit: (text: string) => string | null };
}

export function toast(message: string | ToastDetail, undo?: () => void) {
    dispatchAppEvent('app:toast', typeof message === 'string' ? {message, undo} : message);
}

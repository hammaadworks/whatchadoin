/** Tiny event bus: any component can say something calm, optionally with an Undo. Rendered by <Toast/>. */
export interface ToastDetail {
    message: string;
    undo?: () => void;
}

export function toast(message: string, undo?: () => void) {
    window.dispatchEvent(new CustomEvent<ToastDetail>('app:toast', {detail: {message, undo}}));
}

import type { AppEventMap, AppEventType } from '../types/events';

type DetailArg<K extends AppEventType> = AppEventMap[K] extends void ? [] : [detail: AppEventMap[K]];

export function dispatchAppEvent<K extends AppEventType>(type: K, ...detail: DetailArg<K>): void {
    window.dispatchEvent(new CustomEvent(type, { detail: detail[0] }));
}

export function addAppEventListener<K extends AppEventType>(type: K, handler: (event: CustomEvent<AppEventMap[K]>) => void): () => void {
    const listener = (e: Event) => handler(e as CustomEvent<AppEventMap[K]>);
    window.addEventListener(type, listener);
    return () => window.removeEventListener(type, listener);
}

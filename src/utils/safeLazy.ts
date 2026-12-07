import * as React from 'react';

/** React.lazy that retries a failed chunk load once (a stale cache or a network blip). */
export function safeLazy<T extends React.ComponentType<any>>(factory: () => Promise<{ default: T }>) {
    return React.lazy(async () => {
        try {
            return await factory();
        } catch (err) {
            console.warn('Dynamic chunk load failed, retrying once...', err);
            await new Promise(r => setTimeout(r, 200));
            return await factory();
        }
    });
}

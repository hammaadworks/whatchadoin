import {useEffect} from 'react';

/** Keeps the screen awake (the clicker, Talk mode); silently does nothing where the browser does not allow it. */
export function useWakeLock() {
    useEffect(() => {
        type Sentinel = { release: () => Promise<void> };
        const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } };
        if (!nav.wakeLock) return;
        let lock: Sentinel | null = null;
        let gone = false;
        const take = () => {
            if (document.visibilityState !== 'visible') return;
            nav.wakeLock!.request('screen').then(l => {
                if (gone) void l.release();
                else lock = l;
            }, () => undefined);
        };
        take();
        document.addEventListener('visibilitychange', take);
        return () => {
            gone = true;
            document.removeEventListener('visibilitychange', take);
            void lock?.release().catch(() => undefined);
        };
    }, []);
}

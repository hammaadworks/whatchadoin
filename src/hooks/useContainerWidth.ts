import {useEffect, useState} from 'react';

/** The app root (see .layout in shell.css). Layout decisions follow this element, not the window. */
export function getAppRoot(): HTMLElement | null {
    return document.querySelector<HTMLElement>('.layout');
}

/** Current width of the app container, falling back to the window when it is not mounted yet. */
export function getContainerWidth(): number {
    return getAppRoot()?.clientWidth || window.innerWidth;
}

/** True while the app container is at most `maxWidth` px wide. Re-evaluates on container resize. */
export function useContainerNarrow(maxWidth: number): boolean {
    const [narrow, setNarrow] = useState(() => getContainerWidth() <= maxWidth);
    useEffect(() => {
        const root = getAppRoot();
        if (!root) return;
        const update = () => setNarrow(root.clientWidth <= maxWidth);
        update();
        const ro = new ResizeObserver(update);
        ro.observe(root);
        return () => ro.disconnect();
    }, [maxWidth]);
    return narrow;
}

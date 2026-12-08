import {useRef} from 'react';

/** Below this a drag snaps the pane shut into its rail; above it the pane opens at the dragged width. */
export const SNAP_CLOSE_PX = 140;
const MIN_OPEN_PX = 240;
const MIN_MIDDLE_PX = 360;
const KEY_STEP_PX = 32;

/** The width a drag ends at: null = collapse, else clamped so the middle pane keeps room. */
export function resolvePaneWidth(dragged: number, mainWidth: number, otherPaneWidth: number): number | null {
    if (dragged < SNAP_CLOSE_PX) return null;
    const max = Math.max(MIN_OPEN_PX, mainWidth - otherPaneWidth - MIN_MIDDLE_PX - 32);
    return Math.round(Math.min(Math.max(dragged, MIN_OPEN_PX), max));
}

type Props = {
    side: 'left' | 'right';
    label: string;
    collapsed: boolean;
    /** null = collapse into the rail, undefined = back to the default width */
    onResize: (width: number | null | undefined) => void;
};

/** The drag handle in the gap beside a side pane (wide layout only). */
export default function PaneResizer({side, label, collapsed, onResize}: Props) {
    const drag = useRef<{x: number; w: number; main: HTMLElement; other: number; last: number} | null>(null);
    const colVar = side === 'left' ? '--left-col' : '--right-col';

    const measure = (el: HTMLElement) => {
        const main = el.closest<HTMLElement>('.main-content')!;
        const pane = (s: string) => main.querySelector<HTMLElement>(`:scope > .${s}-pane`)?.getBoundingClientRect().width ?? 0;
        return {main, w: pane(side), other: pane(side === 'left' ? 'right' : 'left')};
    };
    const finish = (w: number, main: HTMLElement, other: number) => {
        main.style.removeProperty(colVar);
        onResize(resolvePaneWidth(w, main.getBoundingClientRect().width, other));
    };

    return (
        <div
            className={`pane-resizer pane-resizer-${side}`}
            role="separator"
            aria-orientation="vertical"
            aria-label={`Resize ${label} pane`}
            title={`Drag to resize ${label} · drag to the edge to hide · double-click to reset`}
            tabIndex={0}
            onPointerDown={e => {
                if (e.button !== 0) return;
                const {main, w, other} = measure(e.currentTarget);
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = {x: e.clientX, w, main, other, last: w};
                main.classList.add('is-resizing');
            }}
            onPointerMove={e => {
                const d = drag.current;
                if (!d) return;
                const dx = e.clientX - d.x;
                d.last = d.w + (side === 'left' ? dx : -dx);
                const shown = resolvePaneWidth(d.last, d.main.getBoundingClientRect().width, d.other);
                d.main.style.setProperty(colVar, shown === null ? 'var(--pane-collapsed-width)' : `${shown}px`);
            }}
            onPointerUp={e => {
                const d = drag.current;
                if (!d) return;
                drag.current = null;
                d.main.classList.remove('is-resizing');
                e.currentTarget.releasePointerCapture(e.pointerId);
                if (Math.abs(d.last - d.w) < 3) { d.main.style.removeProperty(colVar); return; } // a click, not a drag
                finish(d.last, d.main, d.other);
            }}
            onPointerCancel={() => {
                drag.current?.main.classList.remove('is-resizing');
                drag.current?.main.style.removeProperty(colVar);
                drag.current = null;
            }}
            onDoubleClick={() => onResize(undefined)}
            onKeyDown={e => {
                const grow = side === 'left' ? 'ArrowRight' : 'ArrowLeft';
                const shrink = side === 'left' ? 'ArrowLeft' : 'ArrowRight';
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onResize(collapsed ? undefined : null);
                } else if (e.key === grow || e.key === shrink) {
                    e.preventDefault();
                    const {main, w, other} = measure(e.currentTarget);
                    const next = collapsed ? (e.key === grow ? MIN_OPEN_PX : w) : w + (e.key === grow ? KEY_STEP_PX : -KEY_STEP_PX);
                    finish(next, main, other);
                }
            }}
        />
    );
}

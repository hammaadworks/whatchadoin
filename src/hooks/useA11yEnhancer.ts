import {useEffect} from 'react';

const CONTROL = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea';
let uid = 0;

/** Pair a <label> that has no `for` with the control that follows it (same wrapper, or the wrapper's next sibling). */
function pairLabels(root: ParentNode) {
    root.querySelectorAll<HTMLLabelElement>('label:not([for])').forEach((label) => {
        if (label.querySelector(CONTROL) || label.querySelector('input,select,textarea')) return;
        let cur: Element | null = label;
        for (let hop = 0; hop < 3 && cur; hop++) {
            const sib: Element | null = cur.nextElementSibling;
            const control = sib ? (sib.matches(CONTROL) ? sib : sib.querySelector(CONTROL)) : null;
            if (control instanceof HTMLElement) {
                if (!control.id) control.id = `a11y-ctl-${++uid}`;
                if (!document.querySelector(`label[for="${control.id}"]`)) label.htmlFor = control.id;
                return;
            }
            cur = cur.parentElement;
        }
    });
}

/** Controls that still have no name but carry a title or placeholder get that as their accessible name. */
function nameFromTitle(root: ParentNode) {
    root.querySelectorAll<HTMLElement>('button:not([aria-label]):not([aria-labelledby]), input:not([aria-label]):not([type=hidden]), select:not([aria-label]), textarea:not([aria-label])').forEach((el) => {
        if (el instanceof HTMLButtonElement && (el.textContent || '').trim()) return;
        if (!(el instanceof HTMLButtonElement) && ((el as HTMLInputElement).labels?.length ?? 0) > 0) return;
        const hint = el.getAttribute('title') || (el as HTMLInputElement).placeholder;
        if (hint) el.setAttribute('aria-label', hint);
    });
}

/** Text that can be cut with an ellipsis keeps its full text in a tooltip (and for pointer users who hover). */
function titleTruncated(root: ParentNode) {
    root.querySelectorAll<HTMLElement>('h3:not([title]), [style*="ellipsis"]:not([title]), .clamp-1:not([title]), .clamp-2:not([title])').forEach((el) => {
        if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) {
            const t = (el.textContent || '').trim();
            if (t) el.setAttribute('title', t);
        }
    });
}

/**
 * Many forms in this app put a <label> next to a control without linking them, and a few icon buttons carry only a
 * `title`. Screen readers need the link, so this keeps the DOM honest app-wide instead of patching 100 call sites.
 * It only adds attributes (for/id/aria-label); it never changes layout or behaviour.
 */
export function useA11yEnhancer() {
    useEffect(() => {
        let frame = 0;
        const run = () => {
            frame = 0;
            pairLabels(document);
            nameFromTitle(document);
            titleTruncated(document);
        };
        const schedule = () => { if (!frame) frame = requestAnimationFrame(run); };
        schedule();
        const mo = new MutationObserver(schedule);
        mo.observe(document.body, {childList: true, subtree: true});
        return () => { mo.disconnect(); if (frame) cancelAnimationFrame(frame); };
    }, []);
}

import { useState } from 'react';

/**
 * Long names are stored in full and shown cut at `max` characters with "…" (his rule 2026-12-10: "always store the
 * full"). A click (or Enter/Space) shows the full text and does nothing else (inside a step's label it never ticks the
 * step). Inside a button (a row toggle) pass `still`: it then only clips, with the full text on hover.
 */
export default function ClipText({ text, max = 20, still = false }: { text: string; max?: number; still?: boolean }) {
    const [open, setOpen] = useState(false);
    if (text.length <= max) return <>{text}</>;
    const short = `${text.slice(0, max).trimEnd()}…`;
    if (still) return <span title={text}>{short}</span>;
    const toggle = (e: { stopPropagation: () => void; preventDefault: () => void }) => { e.preventDefault(); e.stopPropagation(); setOpen(o => !o); };
    return (
        <span role="button" tabIndex={0} className="clip-text" title={open ? undefined : text} aria-expanded={open}
              onClick={toggle} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') toggle(e); }}>
            {open ? text : short}
        </span>
    );
}

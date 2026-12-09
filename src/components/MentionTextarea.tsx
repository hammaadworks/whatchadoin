import {useRef, useState} from 'react';
import {mentionTag} from '../utils/lookup';
import getCaretCoordinates from 'textarea-caret';

/** One thing you can @-tag: a goal or habit (inserted as @Name-With-Hyphens, like milestones) or a habit tag (inserted as #tag). */
/** `text` = what to insert when it differs from @Name (a counter link: @Face-Zikr/SubhanAllah). */
export interface MentionOption { id: string; name: string; type: string; text?: string }

interface Props extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> {
    value: string;
    onChange: (value: string) => void;
    options: MentionOption[];
}

const MAX_SHOWN = 8;
export const mentionText = (o: MentionOption) => o.text ?? (o.type === 'Tag' ? `#${o.name}` : mentionTag(o.name));

/** A textarea where typing @ lists goals, habits and tags to tag; arrows + Enter/Tab pick, Escape closes. */
export default function MentionTextarea({value, onChange, options, onKeyDown, ...rest}: Props) {
    const ref = useRef<HTMLTextAreaElement>(null);
    const [query, setQuery] = useState<string | null>(null);
    const [index, setIndex] = useState(0);
    const [pos, setPos] = useState({top: 0, left: 0});
    const q = (query ?? '').toLowerCase().replace(/-/g, ' ');
    const shown = query === null ? [] : options.filter(o => o.name.toLowerCase().includes(q)).slice(0, MAX_SHOWN);

    const track = (el: HTMLTextAreaElement) => {
        const word = el.value.slice(0, el.selectionStart).split(/\s/).pop() || '';
        if (!word.startsWith('@')) { setQuery(null); return; }
        const c = getCaretCoordinates(el, el.selectionStart);
        setPos({top: c.top + c.height - el.scrollTop + 4, left: Math.min(c.left, el.clientWidth - 220)});
        setQuery(word.slice(1));
        setIndex(0);
    };
    const pick = (o: MentionOption) => {
        const el = ref.current;
        if (!el) return;
        const cut = el.selectionStart;
        const before = value.slice(0, cut).replace(/@\S*$/, `${mentionText(o)} `);
        onChange(before + value.slice(cut));
        setQuery(null);
        requestAnimationFrame(() => { el.focus(); el.setSelectionRange(before.length, before.length); });
    };

    return (
        <div className="mention-wrap">
            <textarea {...rest} ref={ref} value={value}
                      aria-autocomplete="list" aria-expanded={shown.length > 0}
                      onChange={e => { onChange(e.target.value); track(e.target); }}
                      onClick={e => track(e.currentTarget)}
                      onBlur={() => setQuery(null)}
                      onKeyDown={e => {
                          if (shown.length) {
                              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                                  e.preventDefault();
                                  setIndex(i => (i + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length);
                                  return;
                              }
                              if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(shown[index]!); return; }
                              if (e.key === 'Escape') { e.preventDefault(); setQuery(null); return; }
                          }
                          onKeyDown?.(e);
                      }}/>
            {shown.length > 0 && (
                <ul className="mention-menu" role="listbox" style={{top: pos.top, left: Math.max(0, pos.left)}}>
                    {shown.map((o, i) => (
                        <li key={`${o.type}-${o.id}`} role="option" aria-selected={i === index}
                            className={i === index ? 'is-active' : ''}
                            onMouseDown={e => { e.preventDefault(); pick(o); }}
                            onMouseEnter={() => setIndex(i)}>
                            <span className="mention-name">{o.type === 'Tag' ? `#${o.name}` : o.name}</span>
                            <span className="mention-type">{o.type}</span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

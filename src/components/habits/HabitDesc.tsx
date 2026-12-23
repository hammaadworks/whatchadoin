import {toast} from '../../utils/toast';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {getVaultMemos} from '../../services/vaultMemos';
import {currentCounters} from '../../utils/counterStore';
import {mapCounterGoLinks, mapCounterLinks, parseCounterGoLinks, parseCounterLinks, resolveCounterLink} from '../../utils/counterLinks';
import {dispatchAppEvent} from '../../utils/events';
import {taskLineIndex} from '../../utils/habitSteps';
import ClipText from '../ClipText';

/** "[[Note]]" / "[[Note|label]]" become links to the vault note (a "#note:" href passes the Markdown URL filter). */
const WIKILINK = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
const withNoteLinks = (md: string) => md.replace(WIKILINK, (_m, note: string, label?: string) => `[${label || note}](#note:${encodeURIComponent(note.trim())})`);

/** "+34 @Face-Zikr/SubhanAllah" becomes a "#counter:" link the renderer draws as a chip. */
const withCounterLinks = (md: string) => mapCounterLinks(md, raw => `[${raw}](#counter:${encodeURIComponent(raw)})`);
/** A bare "@Workout" becomes a "#go-counter:" link: a chip that opens that counter. Runs first, so "+34 @X" is never taken. */
const withCounterGoLinks = (md: string) => mapCounterGoLinks(md, raw => `[${raw}](#go-counter:${encodeURIComponent(raw)})`);

function CounterGoChip({raw}: {raw: string}) {
    const link = parseCounterGoLinks(raw)[0];
    const hit = link && resolveCounterLink(link, currentCounters());
    // a bare "@word" that names no counter is plain text ("call mum @home"), not a broken chip
    if (!hit) return <span>{raw}</span>;
    return (
        <button type="button" className="desc-counter-chip desc-counter-go" title={`Open ${hit.counterName} in Counters`}
                onClick={e => { e.preventDefault(); e.stopPropagation(); dispatchAppEvent('open-counter', hit.counterId); }}>
            {hit.counterName}{hit.itemName ? <> › <ClipText text={hit.itemName}/></> : ''} →
        </button>
    );
}

function CounterChip({raw}: {raw: string}) {
    const link = parseCounterLinks(raw)[0];
    const hit = link && resolveCounterLink(link, currentCounters());
    if (!hit) return <span className="desc-counter-chip" data-unknown="true" title={`No counter named "${link?.counter.replace(/-/g, ' ')}${link?.item ? ` / ${link.item.replace(/-/g, ' ')}` : ''}": check the spelling`}>{raw} ?</span>;
    return (
        <span className="desc-counter-chip" title={`Ticking this step adds ${hit.amount}${hit.itemUnit ? ` ${hit.itemUnit}` : ''} to ${hit.counterName}${hit.itemName ? ` › ${hit.itemName}` : ''}`}>
            +{hit.amount}{hit.itemUnit ? ` ${hit.itemUnit}` : ''} {hit.counterName}{hit.itemName ? <> › <ClipText text={hit.itemName}/></> : ''}
        </span>
    );
}

async function openVaultNote(link: string, isPublicView?: boolean) {
    const vault = getVaultMemos();
    // "[[Zikr#Before Relax]]": resolve the note alone (Obsidian finds no file for "Zikr#Before Relax"), open at the heading
    const [note, heading] = link.split('#');
    const path = vault && await vault.resolve(note!.trim(), '');
    if (!vault || !path) return;
    if (isPublicView) {
        // D46 step 5: Public Mode never opens a private memo (a memo without the `public` scope)
        const memo = (await vault.list()).find(m => m.path === path);
        if (memo && !memo.scopes.includes('public')) { toast('Private memo: hidden in Public Mode.'); return; }
    }
    await vault.open(heading?.trim() ? `${path}#${heading.trim()}` : path);
}

interface Props {
    text: string;
    /** Steps ticked today: their text (an index from before 2026-12-07 still counts). The [x] in the text is ignored, so every day starts fresh. */
    checked: Array<string | number>;
    /** Ticks are saved by the step's text, so editing the description mid-day never moves a tick onto another step. */
    onToggle: (label: string, index: number) => void;
    isPublicView?: boolean;
}

/** A habit's description as Markdown; "- [ ]" lines become checkboxes ticked per day (his ask 2026-12-07). */
export default function HabitDesc({text, checked, onToggle, isPublicView}: Props) {
    const lines = taskLineIndex(text);
    const done = new Set(checked);
    return (
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
            a: ({node: _n, href, ...p}) => href?.startsWith('#counter:')
                ? <CounterChip raw={decodeURIComponent(href.slice(9))}/>
                : href?.startsWith('#go-counter:')
                ? <CounterGoChip raw={decodeURIComponent(href.slice(12))}/>
                : href?.startsWith('#note:')
                // outside Obsidian there is no vault: the name stays as plain text
                ? (getVaultMemos() ? <a {...p} href={href} onClick={e => { e.preventDefault(); e.stopPropagation(); void openVaultNote(decodeURIComponent(href.slice(6)), isPublicView); }}/> : <span>{p.children}</span>)
                : <a {...p} href={href} target="_blank" rel="noopener noreferrer"/>,
            // numbered steps draw their own number (see index.css): Safari puts a list marker on its own line when the
            // item holds a flex row, so "1." floated away from its step on iPhone (his report 2026-12-11)
            ol: ({node: _n, start, style, ...p}) => <ol {...p} start={start} style={{...style, counterReset: `desc-step ${(start ?? 1) - 1}`}}/>,
            input: ({node: _n, ...p}) => (p.type === 'checkbox' ? null : <input {...p}/>), // li draws its own
            li: ({node, children, className, ...p}) => {
                const task = lines.get(node?.position?.start.line ?? -1);
                if (!String(className || '').includes('task-list-item') || task === undefined) return <li className={className} {...p}>{children}</li>;
                const on = done.has(task.label) || done.has(task.index);
                return (
                    <li className={`${className} habit-desc-task`} data-done={on ? 'true' : undefined} {...p}>
                        <label>
                            <input type="checkbox" checked={on} onChange={() => onToggle(task.label, task.index)}/>
                            <span>{children}</span>
                        </label>
                    </li>
                );
            },
        }}>
            {withCounterLinks(withCounterGoLinks(withNoteLinks(text)))}
        </ReactMarkdown>
    );
}

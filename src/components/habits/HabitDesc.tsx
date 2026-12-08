import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {getVaultMemos} from '../../services/vaultMemos';

/** "[[Note]]" / "[[Note|label]]" become links to the vault note (a "#note:" href passes the Markdown URL filter). */
const WIKILINK = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
const withNoteLinks = (md: string) => md.replace(WIKILINK, (_m, note: string, label?: string) => `[${label || note}](#note:${encodeURIComponent(note.trim())})`);

async function openVaultNote(link: string) {
    const vault = getVaultMemos();
    const path = vault && await vault.resolve(link, '');
    if (vault && path) await vault.open(path);
}

/** A Markdown task line: "- [ ] x", "* [x] x", "1. [ ] x". */
const TASK_LINE = /^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]\s/;

/** 1-based line number -> the task's index (reading order) and its label (the step's own text). */
export function taskLineIndex(md: string): Map<number, { index: number; label: string }> {
    const map = new Map<number, { index: number; label: string }>();
    md.split('\n').forEach((line, i) => {
        if (TASK_LINE.test(line)) map.set(i + 1, { index: map.size, label: line.replace(TASK_LINE, '').trim().replace(/\s+/g, ' ') });
    });
    return map;
}

interface Props {
    text: string;
    /** Steps ticked today: their text (an index from before 2026-12-07 still counts). The [x] in the text is ignored, so every day starts fresh. */
    checked: Array<string | number>;
    /** Ticks are saved by the step's text, so editing the description mid-day never moves a tick onto another step. */
    onToggle: (label: string, index: number) => void;
}

/** A habit's description as Markdown; "- [ ]" lines become checkboxes ticked per day (his ask 2026-12-07). */
export default function HabitDesc({text, checked, onToggle}: Props) {
    const lines = taskLineIndex(text);
    const done = new Set(checked);
    return (
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
            a: ({node: _n, href, ...p}) => href?.startsWith('#note:')
                // outside Obsidian there is no vault: the name stays as plain text
                ? (getVaultMemos() ? <a {...p} href={href} onClick={e => { e.preventDefault(); e.stopPropagation(); void openVaultNote(decodeURIComponent(href.slice(6))); }}/> : <span>{p.children}</span>)
                : <a {...p} href={href} target="_blank" rel="noopener noreferrer"/>,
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
            {withNoteLinks(text)}
        </ReactMarkdown>
    );
}

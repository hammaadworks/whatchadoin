/**
 * The two Markdown rules the journal depends on (D140): fenced code blocks (CommonMark) and headings. A journal entry
 * lives under its own heading inside a note the user also writes in, so an entry must never carry a heading or an
 * open fence that would change where the note's sections begin and end.
 */

/** A fence line (CommonMark 4.5): up to 3 spaces, then 3+ backticks or tildes; a backtick fence's info string has no backtick. */
export function fenceOpening(line: string): { char: string; len: number } | null {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!m) return null;
    if (m[1]![0] === '`' && m[2]!.includes('`')) return null;
    return { char: m[1]![0]!, len: m[1]!.length };
}

/** Does `line` close a fence opened with `open`: same character, at least as long, nothing after it but spaces. */
export function fenceCloses(line: string, open: { char: string; len: number }): boolean {
    const m = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
    return !!m && m[1]![0] === open.char && m[1]!.length >= open.len;
}

/**
 * Walks the lines, telling `visit` whether each one is inside a fenced code block (the fence lines themselves count
 * as inside). Returns the fence still open at the end, or null. `breaks` names lines that end any open fence.
 */
export function walkFences(lines: string[], visit: (line: string, i: number, inFence: boolean) => void, breaks?: (line: string) => boolean): { char: string; len: number } | null {
    let open: { char: string; len: number } | null = null;
    lines.forEach((line, i) => {
        // `breaks`: a line that always ends an open fence (a journal entry heading: an old entry may have left one open, D143)
        if (open && breaks?.(line)) open = null;
        if (open) { visit(line, i, true); if (fenceCloses(line, open)) open = null; return; }
        const f = fenceOpening(line);
        if (f) { open = f; visit(line, i, true); return; }
        visit(line, i, false);
    });
    return open;
}

/** CRLF and CR line endings as LF, for reading. */
export const lf = (text: string) => text.replace(/\r\n?/g, '\n');

/**
 * An entry's text, safe to put under a heading in someone's note: lines trimmed at the end; a heading of level 1-3
 * outside code becomes level 4 (it stays a heading, but can no longer end the journal section or the entry); a code
 * fence left open is closed, so the note's later headings still count.
 */
export function safeEntryBody(text: string): string {
    const lines = lf(text).trim().split('\n').map((l) => l.trimEnd());
    const out: string[] = [];
    const open = walkFences(lines, (line, _i, inFence) => {
        out.push(inFence ? line : line.replace(/^( {0,3})#{1,3}(?=[ \t]|$)/, '$1####'));
    });
    if (open) out.push(open.char.repeat(open.len));
    return out.join('\n');
}

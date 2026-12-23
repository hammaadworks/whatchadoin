/**
 * Talk's yes before anything destructive (delete_*, clear_*, reset, archive). The first call asks the question; the same
 * call goes through only after a yes that came AFTER the question: a spoken yes from a user turn that began after the
 * question was asked (so the request itself, "can you delete it?", never counts), or the on-screen Yes button (always
 * there, and the only way when the provider gives no transcript of the user). `confirm: true` from the model alone never
 * passes.
 */
const YES = /\b(yes|yeah|yep|yup|sure|ok(ay)?|do it|go ahead|confirm(ed)?|please do)\b/i;
const NO = /\b(no|nope|don'?t|stop|cancel|wait)\b/i;

interface Pending { question: string; askedAtTurn: number; yes: boolean }

/** How long check() waits for the final transcript of a user turn already under way (OpenAI sends it after the speech). */
export const TRANSCRIPT_WAIT_MS = 1500;

export function createYesGate(onAsk: (question: string | null) => void = () => {}, waitMs = TRANSCRIPT_WAIT_MS) {
    const pending = new Map<string, Pending>();
    let turn = 0;
    let currentTurn = 0;
    let heardTurn = 0;
    let wake: (() => void) | null = null;
    const keyOf = (name: string, args: Record<string, unknown>) => {
        const {confirm: _c, ...rest} = args;
        return `${name}:${JSON.stringify(rest, Object.keys(rest).sort())}`;
    };
    const labelOf = (name: string, args: Record<string, unknown>) => {
        const what = args.name ?? args.title ?? args.text ?? '';
        const kind = name.replace(/^(delete|clear|reset|archive)_/, '').replace(/_/g, ' ');
        return name.startsWith('clear_') ? `Clear all ${kind}?` : `${name.startsWith('reset') ? 'Reset' : name.startsWith('archive') ? 'Archive' : 'Delete'} ${what ? `"${what}"` : `this ${kind}`}?`;
    };
    const latest = () => [...pending.values()].pop() ?? null;
    return {
        /** The user started speaking (a new turn). */
        userTurnBegan() { currentTurn = ++turn; },
        /** A final piece of what the user said, in the turn that is going on. */
        heard(text: string) {
            const yes = YES.test(text) && !NO.test(text);
            for (const p of pending.values()) if (currentTurn > p.askedAtTurn) p.yes = yes;
            heardTurn = currentTurn;
            wake?.();
        },
        /** The on-screen Yes / No for the question shown. */
        answer(yes: boolean) {
            const p = latest();
            if (!p) return;
            if (yes) p.yes = true;
            else { pending.clear(); onAsk(null); }
        },
        /** null = go ahead; otherwise the question to ask first. */
        async check(name: string, args: Record<string, unknown>, question?: string): Promise<string | null> {
            const key = keyOf(name, args);
            let p = pending.get(key);
            // the user is answering right now but the words are not written yet: wait a moment for them
            if (p && !p.yes && currentTurn > p.askedAtTurn && heardTurn < currentTurn) {
                await new Promise<void>(r => { const t = setTimeout(r, waitMs); wake = () => { clearTimeout(t); r(); }; });
                wake = null;
                p = pending.get(key);
            }
            if (p?.yes) { pending.delete(key); onAsk(latest()?.question ?? null); return null; }
            if (p) { onAsk(p.question); return p.question; } // asked before: keep its turn, so the answer under way still counts
            const q = question ?? labelOf(name, args);
            pending.set(key, {question: q, askedAtTurn: turn, yes: false}); // turns that begin after this moment may answer it
            onAsk(q);
            return q;
        },
    };
}

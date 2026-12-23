/**
 * Talk's pieces that are not drawing (TalkView uses them; tests drive them as they run).
 */
import type {RunOutcome} from '../ai/aiToolRunner';
import type {CounterItem} from '../../types/counter';
import {runToolCalls, sumsUp, type ToolCall} from './countBatcher';

/**
 * The provider hands one model message's tool calls here: merged count-along writes, everything else in order, one at
 * a time (each Undo holds only its own change). Resolves with what the model reads back, in the calls' order.
 */
export function makeToolHandler(run: (name: string, args: Record<string, unknown>) => Promise<RunOutcome>, counters: () => CounterItem[], onAction: (o: RunOutcome) => void) {
    return async (calls: ToolCall[]): Promise<string[]> =>
        (await runToolCalls(calls, run, args => sumsUp(counters())(args), onAction)).map(o => o.content);
}

/**
 * Talk's audio contexts: iPhone lets audio start only from a tap, so each attempt gets one made in a tap (Talk, then each
 * "Try again"). Every context is closed exactly once: by the attempt that took it, or when a newer tap replaces it, or
 * when Talk closes; iOS allows only a few at a time.
 */
export class AttemptContexts {
    private waiting: AudioContext | null;
    constructor(first: AudioContext | null) { this.waiting = first; }

    /** A "Try again" tap made a new one. */
    fromTap(ctx: AudioContext | null) { void this.waiting?.close().catch(() => undefined); this.waiting = ctx; }

    /** The context for the attempt that starts now, and its close (safe to call more than once). */
    take(): {ctx: AudioContext | null; close: () => void} {
        const ctx = this.waiting;
        this.waiting = null;
        let closed = false;
        return {ctx, close: () => { if (ctx && !closed) { closed = true; void ctx.close().catch(() => undefined); } }};
    }

    /** Talk closed: a context no attempt took is closed too. */
    dispose() { this.fromTap(null); }
}

/**
 * Public Mode changed while a talk runs. The talk started with a prompt that may name private items, so switching it ON
 * ends the talk (a plain line; a restart needs a tap for iPhone audio). Switching it OFF keeps going: the runner reads
 * Public Mode at every call. `startedPublic` = Public Mode when the live session started (null = no live session).
 */
export const publicModeChange = (startedPublic: boolean | null, nowPublic: boolean): 'end' | 'keep' =>
    startedPublic === false && nowPublic ? 'end' : 'keep';

export const PUBLIC_MODE_ENDED = 'Public Mode is on now. Tap Try again so I only talk about public items.';

/**
 * Checks Public Mode for a live talk and ends it when it was switched ON since the talk started (also while it was still
 * connecting: called right after the session goes live, and on every switch). Returns true when it ended the talk.
 */
export function endTalkIfPublicNow(session: {stop(): Promise<void>} | null, startedPublic: boolean | null, nowPublic: boolean, onEnded: (line: string) => void): boolean {
    if (!session || publicModeChange(startedPublic, nowPublic) === 'keep') return false;
    void session.stop();
    onEnded(PUBLIC_MODE_ENDED);
    return true;
}

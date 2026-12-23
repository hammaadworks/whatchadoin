/**
 * Count-along (D123, D132): the tool calls of one model message are run here. update_counter calls in that message for
 * the same counter, item (any case) and note become ONE write with the summed delta, run where the first of them sits;
 * every merged call gets that write's answer (the new total). Other tools run in their order, one at a time.
 *
 * Only counters that add up (measure 'total'): on a best/latest counter a delta is one entry (a set of 8, a weigh-in),
 * so "8" and "10" stay two entries, never one of 18 (`sums` decides).
 *
 * Why per message and not a timer: tools are declared BLOCKING, so the model waits for each answer; a timer that waits
 * for "quiet" only delayed every answer and never merged anything (review 2026-12-22). The prompt asks the model to send
 * one update_counter per pause; when it sends many in one message, they are merged here.
 */
import type {RunOutcome} from '../ai/aiToolRunner';
import type {CounterItem} from '../../types/counter';
import {findByNameOrId} from '../../utils/lookup';
import {measureOf} from '../../utils/counterModel';

type Run = (name: string, args: Record<string, unknown>) => Promise<RunOutcome>;
export interface ToolCall { name: string; args: Record<string, unknown> }

const countKey = (a: Record<string, unknown>) =>
    JSON.stringify([a.counterId ?? '', String(a.name ?? '').toLowerCase(), String(a.item ?? '').toLowerCase(), a.why ?? '']);

/** The calls to run: merged update_counter calls appear once (at the first), with `of` = the indexes they answer. */
export function planToolCalls(calls: ToolCall[], sums: (args: Record<string, unknown>) => boolean): Array<ToolCall & {of: number[]}> {
    const plan: Array<ToolCall & {of: number[]}> = [];
    const merged = new Map<string, ToolCall & {of: number[]}>();
    calls.forEach((c, i) => {
        const delta = Number(c.args.delta);
        if (c.name === 'update_counter' && Number.isFinite(delta) && delta > 0 && sums(c.args)) {
            const key = countKey(c.args);
            const m = merged.get(key);
            if (m) { m.args = {...m.args, delta: Number(m.args.delta) + delta}; m.of.push(i); return; }
            const entry = {name: c.name, args: {...c.args}, of: [i]};
            merged.set(key, entry);
            plan.push(entry);
            return;
        }
        plan.push({...c, of: [i]});
    });
    return plan;
}

/** Runs one message's tool calls (merged as above), in order; answers come back in the calls' order. */
export async function runToolCalls(calls: ToolCall[], run: Run, sums: (args: Record<string, unknown>) => boolean, onDone?: (o: RunOutcome) => void): Promise<RunOutcome[]> {
    const out: RunOutcome[] = new Array(calls.length);
    for (const step of planToolCalls(calls, sums)) {
        const o = await run(step.name, step.args);
        onDone?.(o);
        for (const i of step.of) out[i] = o;
    }
    return out;
}

/** True when the counter named by the call adds its deltas up (measure 'total'); an unknown counter is not merged. */
export const sumsUp = (counters: CounterItem[]) => (args: Record<string, unknown>): boolean => {
    const c = findByNameOrId(counters, args.counterId as string | undefined, args.name as string | undefined);
    return !!c && measureOf(c) === 'total';
};

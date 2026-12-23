/**
 * One user turn of the whatchadoin_ai chat: ask the model, run the tools it calls, feed the results back, repeat.
 * At most MAX_TOOL_ROUNDS tool rounds (A.6); then the model is asked once more with tools switched off, so it answers in
 * words, and the turn reports `stopped`. Arguments that are not JSON become a tool error the model can fix (A.7).
 */
import type {ChatMessage, ProviderResult} from '../../utils/aiProviders';
import type {RunOutcome} from './aiToolRunner';
import {MAX_TOOL_ROUNDS} from './agentContext';

export interface TurnOptions {
    /** Calls the model. `toolsOff` = answer in words now. Build the system prompt inside, so each call sees fresh state. */
    send: (messages: ChatMessage[], toolsOff: boolean) => Promise<ProviderResult>;
    run: (name: string, args: Record<string, unknown>) => Promise<RunOutcome>;
    /** Called after every change to the conversation (for the screen). */
    onUpdate?: (messages: ChatMessage[], outcomes: Record<string, RunOutcome>) => void;
    maxRounds?: number;
}

export interface TurnResult { messages: ChatMessage[]; outcomes: Record<string, RunOutcome>; stopped: boolean }

export function parseArgs(raw: string): {args: Record<string, unknown>} | {error: string} {
    if (!raw || !raw.trim()) return {args: {}};
    try {
        const v = JSON.parse(raw);
        return v && typeof v === 'object' && !Array.isArray(v) ? {args: v} : {error: 'the arguments must be a JSON object'};
    } catch (err) {
        return {error: `the arguments were not valid JSON (${err instanceof Error ? err.message : String(err)})`};
    }
}

export async function runTurn(history: ChatMessage[], o: TurnOptions): Promise<TurnResult> {
    const max = o.maxRounds ?? MAX_TOOL_ROUNDS;
    const messages = [...history];
    const outcomes: Record<string, RunOutcome> = {};
    for (let round = 0; ; round++) {
        const toolsOff = round >= max;
        const res = await o.send(messages, toolsOff);
        if (res.type === 'text' || toolsOff) {
            messages.push(toolsOff && res.type === 'tool_call' ? {role: 'assistant', content: res.message.content || 'I stopped here.'} : res.message);
            o.onUpdate?.([...messages], outcomes);
            return {messages, outcomes, stopped: toolsOff};
        }
        messages.push(res.message);
        o.onUpdate?.([...messages], outcomes);
        for (const call of res.toolCalls) {
            const parsed = parseArgs(call.function.arguments);
            const outcome: RunOutcome = 'error' in parsed
                ? {ok: false, content: `Error: ${parsed.error}. Call ${call.function.name} again with valid JSON arguments.`, label: `${call.function.name}: bad arguments`}
                : await o.run(call.function.name, parsed.args);
            outcomes[call.id] = outcome;
            messages.push({role: 'tool', tool_call_id: call.id, content: outcome.content});
            o.onUpdate?.([...messages], outcomes);
        }
    }
}

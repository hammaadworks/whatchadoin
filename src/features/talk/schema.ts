/**
 * The chat's tool list (one contract, D76b, plus whatchadoin_ai's own tools) in each live provider's shape.
 * Gemini Live: `functionDeclarations` with OpenAPI-style schemas (upper-case types, no empty objects); OpenAI Realtime:
 * `{type: 'function', name, description, parameters}` with the JSON schema as it is. Sources: docs/TALK_MODE.md.
 */
import type {ToolDefinition} from '../ai/toolDefinitions';
import {DESTRUCTIVE} from '../ai/aiToolRunner';

type Schema = Record<string, unknown>;

/** Destructive tools take `confirm` in Talk: the model calls again with confirm: true after a spoken yes. */
const CONFIRM = {type: 'boolean', description: 'true only after the user said yes out loud to your "Delete …?" question.'};

export function withConfirm(t: ToolDefinition): ToolDefinition {
    if (!DESTRUCTIVE.test(t.function.name)) return t;
    const p = t.function.parameters;
    return {...t, function: {...t.function, parameters: {...p, properties: {...p.properties, confirm: CONFIRM}}}};
}

/** JSON schema → Gemini Schema; null = leave the property out (an object without properties). */
export function toGeminiSchema(s: Schema): Schema | null {
    const type = String(Array.isArray(s.type) ? s.type[0] : s.type || 'string').toLowerCase();
    const out: Schema = {type: type.toUpperCase()};
    if (typeof s.description === 'string') out.description = s.description;
    if (Array.isArray(s.enum)) out.enum = s.enum.map(String);
    if (type === 'array') out.items = toGeminiSchema((s.items as Schema) || {type: 'string'}) ?? {type: 'STRING'};
    if (type === 'object') {
        const props = Object.entries((s.properties as Record<string, Schema>) || {})
            .map(([k, v]) => [k, toGeminiSchema(v)] as const).filter((e): e is readonly [string, Schema] => !!e[1]);
        if (!props.length) return null;
        out.properties = Object.fromEntries(props);
        const req = Array.isArray(s.required) ? s.required.filter(r => props.some(([k]) => k === r)) : [];
        if (req.length) out.required = req;
    }
    return out;
}

export function toGeminiDeclarations(tools: ToolDefinition[]) {
    return tools.map(withConfirm).map(t => {
        const parameters = toGeminiSchema(t.function.parameters);
        // BLOCKING: the conversation waits for the planner's answer, so "done" is said after it is done
        return {name: t.function.name, description: t.function.description, behavior: 'BLOCKING', ...(parameters ? {parameters} : {})};
    });
}

export function toOpenAIRealtimeTools(tools: ToolDefinition[]) {
    return tools.map(withConfirm).map(t => ({type: 'function' as const, name: t.function.name, description: t.function.description, parameters: t.function.parameters}));
}

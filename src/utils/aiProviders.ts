/**
 * Provider adapter for the in-app assistant (whatchadoin_ai).
 *
 * The conversation is kept in the OpenAI chat shape (role/content/tool_calls/tool), which every
 * provider except Anthropic speaks natively. Anthropic goes through the official SDK and is
 * translated at the edge; its raw content blocks ride along on the assistant message (`_anthropic`)
 * so they are replayed unchanged on the next turn.
 *
 * Transport: inside Obsidian the plugin performs the HTTP call (Obsidian's requestUrl), because a
 * plain fetch from the plugin's iframe is blocked by CORS on several providers, worst on iOS.
 * In the standalone web app it is a normal fetch.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { AIProfile } from '../services/aiConfigStore';

interface HostHttpRequest { url: string; method: string; headers: Record<string, string>; body?: string }
interface HostHttpResponse { status: number; headers: Record<string, string>; text: string }

const hostHttp = (): ((req: HostHttpRequest) => Promise<HostHttpResponse>) | null => {
    if (typeof window === 'undefined') return null;
    const host = (window as unknown as { __WHATCHADOIN_HOST__?: { http?: (r: HostHttpRequest) => Promise<HostHttpResponse> } }).__WHATCHADOIN_HOST__;
    return host?.http ?? null;
};

/** fetch-compatible function that goes through the host when there is one. */
export const transportFetch: typeof fetch = async (input, init) => {
    const http = hostHttp();
    if (!http) return fetch(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
    const body = typeof init?.body === 'string' ? init.body : init?.body == null ? undefined : await new Response(init.body).text();
    const res = await http({ url, method: init?.method || 'GET', headers, body });
    return new Response(res.text, { status: res.status, headers: res.headers });
};

const OPENAI_COMPATIBLE: Record<string, string> = {
    openai: 'https://api.openai.com/v1/chat/completions',
    gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    groq: 'https://api.groq.com/openai/v1/chat/completions',
    openrouter: 'https://openrouter.ai/api/v1/chat/completions',
};

export const SUPPORTED_PROVIDERS = ['anthropic', ...Object.keys(OPENAI_COMPATIBLE), 'custom'];

export interface ChatToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
export interface ChatMessage {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string | null;
    tool_calls?: ChatToolCall[];
    tool_call_id?: string;
    /** Anthropic only: the exact content blocks of this assistant turn, replayed unchanged. */
    _anthropic?: unknown[];
}
export interface ChatTool {
    type: 'function';
    function: { name: string; description: string; parameters: Record<string, unknown> };
}
export type ProviderResult =
    | { type: 'tool_call'; message: ChatMessage; toolCalls: ChatToolCall[] }
    | { type: 'text'; message: ChatMessage };

const systemPrompt = (appState: unknown) => `You are an AI assistant controlling the "whatchadoin" application.
You have the ability to execute tools to change the application state.
Do NOT guess IDs. Use the current state to find IDs.
Current Application State:
${JSON.stringify(appState, null, 2)}`;

export async function sendToProvider(
    messages: ChatMessage[],
    appState: unknown,
    tools: ChatTool[],
    profile: AIProfile,
): Promise<ProviderResult> {
    const { provider, apiKey } = profile;
    if (!apiKey) throw new Error('No API key set for this profile. Add one in Settings → AI.');
    if (provider === 'anthropic') return sendAnthropic(messages, appState, tools, profile);

    const endpoint = provider === 'custom' ? profile.customEndpoint : OPENAI_COMPATIBLE[provider];
    if (!endpoint) throw new Error(`Provider "${provider}" is not supported (or the custom URL is empty).`);

    const response = await transportFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
            model: profile.model,
            messages: [{ role: 'system', content: systemPrompt(appState) }, ...messages.map(stripPrivate)],
            tools: tools.length > 0 ? tools : undefined,
            tool_choice: tools.length > 0 ? 'auto' : undefined,
        }),
    });
    if (!response.ok) throw new Error(`API error (${response.status}): ${await response.text()}`);

    const data = await response.json();
    const message: ChatMessage = data?.choices?.[0]?.message;
    if (!message) throw new Error('The provider returned no message.');
    if (message.tool_calls && message.tool_calls.length > 0) {
        return { type: 'tool_call', message, toolCalls: message.tool_calls };
    }
    return { type: 'text', message };
}

const stripPrivate = ({ _anthropic: _drop, ...m }: ChatMessage) => m;

async function sendAnthropic(
    messages: ChatMessage[],
    appState: unknown,
    tools: ChatTool[],
    profile: AIProfile,
): Promise<ProviderResult> {
    const client = new Anthropic({
        apiKey: profile.apiKey,
        dangerouslyAllowBrowser: true, // the user's own key, in the user's own app; see file header
        fetch: transportFetch,
        ...(profile.customEndpoint ? { baseURL: profile.customEndpoint } : {}),
    });

    const response = await client.beta.messages.create({
        model: profile.model || 'claude-opus-5-5',
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: systemPrompt(appState),
        tools: tools.map((t) => ({
            name: t.function.name,
            description: t.function.description,
            input_schema: { type: 'object' as const, ...t.function.parameters },
        })),
        messages: toAnthropicMessages(messages),
    });

    if (response.stop_reason === 'refusal') {
        return { type: 'text', message: { role: 'assistant', content: 'The model declined this request.' } };
    }

    const text = response.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('\n');
    const toolCalls: ChatToolCall[] = response.content
        .filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use')
        .map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));

    const message: ChatMessage = {
        role: 'assistant',
        content: text || null,
        ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
        _anthropic: response.content,
    };
    return toolCalls.length ? { type: 'tool_call', message, toolCalls } : { type: 'text', message };
}

/** OpenAI-shaped history → Anthropic messages. Consecutive tool results become one user turn. */
function toAnthropicMessages(messages: ChatMessage[]): Anthropic.Beta.BetaMessageParam[] {
    const out: Anthropic.Beta.BetaMessageParam[] = [];
    for (const m of messages) {
        if (m.role === 'system') continue;
        if (m.role === 'tool') {
            const block: Anthropic.Beta.BetaToolResultBlockParam = {
                type: 'tool_result',
                tool_use_id: m.tool_call_id || '',
                content: m.content ?? '',
                ...(typeof m.content === 'string' && m.content.startsWith('Error:') ? { is_error: true } : {}),
            };
            const last = out[out.length - 1];
            if (last && last.role === 'user' && Array.isArray(last.content) &&
                last.content.every((b) => (b as { type: string }).type === 'tool_result')) {
                (last.content as Anthropic.Beta.BetaToolResultBlockParam[]).push(block);
            } else {
                out.push({ role: 'user', content: [block] });
            }
            continue;
        }
        if (m.role === 'assistant') {
            if (m._anthropic) {
                out.push({ role: 'assistant', content: m._anthropic as Anthropic.Beta.BetaContentBlockParam[] });
            } else if (m.tool_calls?.length) {
                // History from another provider: rebuild the tool_use blocks.
                out.push({
                    role: 'assistant',
                    content: [
                        ...(m.content ? [{ type: 'text' as const, text: m.content }] : []),
                        ...m.tool_calls.map((c) => ({
                            type: 'tool_use' as const, id: c.id, name: c.function.name, input: safeJson(c.function.arguments),
                        })),
                    ],
                });
            } else if (m.content) {
                out.push({ role: 'assistant', content: m.content });
            }
            continue;
        }
        out.push({ role: 'user', content: m.content ?? '' });
    }
    return out;
}

const safeJson = (s: string): Record<string, unknown> => {
    try {
        const v = JSON.parse(s);
        return v && typeof v === 'object' ? v : {};
    } catch {
        return {};
    }
};

/** Models that cannot hold a text chat with tools (speech, images, embeddings, music, live audio…). */
const NOT_CHAT = /(embed|tts|transcri|whisper|dall-?e|imagen|image|banana|lyria|veo|audio|realtime|live|moderation|aqa|robotics|computer-use|deep-research|antigravity|search)/i;

/**
 * The chat models this key can use, newest names first. Throws a readable error on a bad key.
 * Anthropic goes through the SDK; every other provider uses the OpenAI-style GET …/models.
 */
export async function listModels(profile: Pick<AIProfile, 'provider' | 'apiKey' | 'customEndpoint'>): Promise<string[]> {
    if (!profile.apiKey) return [];
    let ids: string[] = [];
    if (profile.provider === 'anthropic') {
        const client = new Anthropic({
            apiKey: profile.apiKey,
            dangerouslyAllowBrowser: true,
            fetch: transportFetch,
            ...(profile.customEndpoint ? { baseURL: profile.customEndpoint } : {}),
        });
        for await (const m of client.models.list({ limit: 100 })) ids.push(m.id);
    } else {
        const chat = profile.provider === 'custom' ? profile.customEndpoint : OPENAI_COMPATIBLE[profile.provider];
        if (!chat) return [];
        const url = chat.replace(/\/chat\/completions\/?$/, '/models');
        const res = await transportFetch(url, { method: 'GET', headers: { Authorization: `Bearer ${profile.apiKey}` } });
        if (!res.ok) throw new Error(`API error (${res.status}): ${await res.text()}`);
        const data = await res.json();
        const list = Array.isArray(data) ? (data[0]?.data ?? []) : (data?.data ?? []);
        ids = list.map((m: { id?: string }) => String(m?.id || '')).filter(Boolean);
    }
    const clean = [...new Set(ids.map((id) => id.replace(/^models\//, '')))].filter((id) => !NOT_CHAT.test(id));
    return clean.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
}


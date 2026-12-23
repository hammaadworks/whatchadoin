/**
 * Verifies the AI settings store and the provider adapter against a fake Obsidian host.
 * No network, no real keys, no real data file.   Run: npx tsx scripts/verify-ai-bridge.ts
 */
import assert from 'node:assert/strict';
import { fakeBrowser, ok, passedCount } from './_harness.ts';

// ---- fake browser + fake plugin host -------------------------------------------------------
const hostStore: { ai: string | null } = { ai: null };
const httpLog: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
let httpReplies: Array<{ status: number; body: unknown }> = [];

const win = Object.assign(new EventTarget(), {
    __WHATCHADOIN_HOST__: {
        kind: 'obsidian',
        aiConfig: {
            get: async () => hostStore.ai,
            set: async (j: string) => { hostStore.ai = j; },
        },
        http: async (req: { url: string; method: string; headers: Record<string, string>; body?: string }) => {
            httpLog.push(req);
            const next = httpReplies.shift();
            if (!next) throw new Error('unexpected http call');
            return { status: next.status, headers: { 'content-type': 'application/json' }, text: JSON.stringify(next.body) };
        },
    },
});
const local = fakeBrowser({ window: win });

const store = await import('../src/services/aiConfigStore.ts');
const { sendToProvider, listModels } = await import('../src/utils/aiProviders.ts');


// ---- settings store ------------------------------------------------------------------------
{
    const legacy = { activeProfileId: 'x', profiles: [{ id: 'x', name: 'Old', provider: 'openai', model: 'gpt-4o', apiKey: 'sk-test-legacy' }] };
    const cfg = await store.loadAIConfig(legacy);
    assert.equal(cfg.profiles[0]!.apiKey, 'sk-test-legacy');
    assert.ok(hostStore.ai?.includes('sk-test-legacy'), 'legacy config adopted into the plugin store');
    assert.equal(local.size, 0, 'nothing written to localStorage when a host exists');
    ok('old keyed aiConfig is adopted once into plugin settings, not localStorage');

    const again = await store.loadAIConfig({ activeProfileId: 'y', profiles: [{ id: 'y', provider: 'gemini', apiKey: 'other' }] });
    assert.equal(again.activeProfileId, 'x', 'existing settings win over a later legacy config');
    ok('legacy adoption never overwrites existing settings');

    assert.deepEqual(store.stripSecrets(legacy).profiles.map((p) => p.apiKey), ['']);
    assert.equal(store.hasSecrets(legacy), true);
    assert.equal(store.hasSecrets(store.stripSecrets(legacy)), false);
    assert.equal(legacy.profiles[0]!.apiKey, 'sk-test-legacy', 'stripSecrets does not mutate its input');
    ok('stripSecrets blanks every key without mutating');

    const flat = store.normalizeAIConfig({ provider: 'groq', model: 'm', apiKey: 'k' });
    assert.equal(flat.profiles[0]!.provider, 'groq');
    assert.equal(store.normalizeAIConfig('junk').profiles[0]!.provider, 'anthropic');
    ok('normalizeAIConfig handles the old flat shape and junk');

    let evt: any = null;
    win.addEventListener(store.AI_CONFIG_EVENT, (e) => { evt = (e as CustomEvent).detail; });
    await store.saveAIConfig({ activeProfileId: 'x', profiles: [{ id: 'x', name: 'n', provider: 'anthropic', model: 'claude-opus-5-5', apiKey: 'k2' }] });
    assert.equal(evt?.profiles[0]?.apiKey, 'k2');
    ok('saveAIConfig writes to the host and notifies the app');
}

// ---- Anthropic adapter (through the host relay) ----------------------------------------------
const tools = [{ type: 'function' as const, function: { name: 'add_task', description: 'Add a task', parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } } }];
const claude = { id: 'c', name: 'Claude', provider: 'anthropic', model: 'claude-opus-5-5', apiKey: 'test-key' };
{
    const assistantBlocks = [
        { type: 'thinking', thinking: '', signature: 'sig' },
        { type: 'tool_use', id: 'toolu_1', name: 'add_task', input: { text: 'Fajr' } },
    ];
    httpReplies = [{ status: 200, body: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: assistantBlocks, stop_reason: 'tool_use', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }];
    const r1 = await sendToProvider([{ role: 'user', content: 'add Fajr' }], 'You are whatchadoin_ai.', tools, claude);
    assert.equal(r1.type, 'tool_call');
    if (r1.type !== 'tool_call') throw new Error();
    assert.deepEqual(JSON.parse(r1.toolCalls[0]!.function.arguments), { text: 'Fajr' });
    const req1 = httpLog.at(-1)!;
    assert.match(req1.url, /^https:\/\/api\.anthropic\.com\/v1\/messages/);
    assert.equal(req1.headers['authorization'], 'Bearer test-key'); // the SDK (v1.x) sends API keys as a Bearer token
    assert.ok(req1.headers['anthropic-version']);
    assert.match(req1.headers['anthropic-beta'] ?? '', /server-side-fallback-2026-07-01/);
    const body1 = JSON.parse(req1.body!);
    assert.equal(body1.model, 'claude-opus-5-5');
    assert.equal(body1.fallbacks, 'default');
    assert.match(body1.system, /whatchadoin/);
    assert.deepEqual(body1.tools[0].input_schema.required, ['text']);
    ok('Anthropic request: SDK via host relay, key header, tools mapped, fallbacks on');

    httpReplies = [{ status: 200, body: { id: 'msg_2', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Added.' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }];
    const history = [
        { role: 'user' as const, content: 'add Fajr' },
        r1.message,
        { role: 'tool' as const, tool_call_id: 'toolu_1', content: '{"ok":true}' },
    ];
    const r2 = await sendToProvider(history, '', tools, claude);
    assert.equal(r2.type, 'text');
    assert.equal(r2.message.content, 'Added.');
    const body2 = JSON.parse(httpLog.at(-1)!.body!);
    assert.deepEqual(body2.messages[1].content, assistantBlocks, 'assistant blocks replayed unchanged (thinking included)');
    assert.deepEqual(body2.messages[2], { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '{"ok":true}' }] });
    ok('Anthropic follow-up: blocks replayed unchanged, tool result as a user turn');

    httpReplies = [{ status: 200, body: { id: 'msg_3', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: 'refusal', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } }];
    const r3 = await sendToProvider([{ role: 'user', content: 'x' }], '', [], claude);
    assert.equal(r3.type, 'text');
    ok('Anthropic refusal is reported as text, not a crash');
}

// ---- OpenAI-compatible adapters ---------------------------------------------------------------
{
    for (const [provider, url] of [
        ['openai', 'https://api.openai.com/v1/chat/completions'],
        ['gemini', 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'],
        ['openrouter', 'https://openrouter.ai/api/v1/chat/completions'],
    ] as const) {
        httpReplies = [{ status: 200, body: { choices: [{ message: { role: 'assistant', content: 'hi' } }] } }];
        const r = await sendToProvider([{ role: 'user', content: 'hi' }], '', tools, { id: 'p', name: 'p', provider, model: 'm', apiKey: 'k' });
        assert.equal(r.message.content, 'hi');
        assert.equal(httpLog.at(-1)!.url, url);
        assert.equal(httpLog.at(-1)!.headers['Authorization'] ?? httpLog.at(-1)!.headers['authorization'], 'Bearer k');
    }
    ok('OpenAI / Gemini / OpenRouter go through the host relay with a Bearer key');

    httpReplies = [{ status: 401, body: { error: 'bad key' } }];
    await assert.rejects(sendToProvider([{ role: 'user', content: 'x' }], '', [], { id: 'p', name: 'p', provider: 'openai', model: 'm', apiKey: 'k' }), /401/);
    await assert.rejects(sendToProvider([{ role: 'user', content: 'x' }], '', [], { id: 'p', name: 'p', provider: 'openai', model: 'm', apiKey: '' }), /No API key/);
    ok('HTTP errors and a missing key surface as clear errors');
}

// ---- model list -----------------------------------------------------------------------------
{
    httpReplies = [{ status: 200, body: { object: 'list', data: [
        { id: 'models/gemini-3.8-flash' }, { id: 'models/gemini-flash-lite-latest' }, { id: 'models/gemini-embedding-2' },
        { id: 'models/gemini-3.8-flash-tts' }, { id: 'models/gemini-2.5-flash-image' }, { id: 'models/gemini-2.5-flash' },
    ] } }];
    const list = await listModels({ provider: 'gemini', apiKey: 'k' });
    assert.equal(httpLog.at(-1)!.url, 'https://generativelanguage.googleapis.com/v1beta/openai/models');
    assert.equal(httpLog.at(-1)!.method, 'GET');
    assert.deepEqual(list, ['gemini-flash-lite-latest', 'gemini-3.8-flash', 'gemini-2.5-flash']);
    assert.deepEqual(await listModels({ provider: 'gemini', apiKey: '' }), []);
    ok('model list: prefix stripped, non-chat models dropped, no call without a key');
}

{
    // One tool contract (his ask 2026-12-07: "make sure that MCPs can do what the UI can, so we are in sync"):
    // every definition is an MCP handler or shared tool, a browser (WebMCP) tool, and a tool whatchadoin_ai runs.
    const fs = await import('node:fs');
    const read = (p: string) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
    const { AI_TOOL_DEFINITIONS } = await import('../src/features/ai/toolDefinitions.ts');
    const registry = read('../src/features/ai/SharedToolRegistry.tsx');
    const runner = read('../src/hooks/useAppTools.ts');
    const mcp = read('../mcp-server/handlers.ts');
    const app = read('../src/App.tsx');
    const defs = AI_TOOL_DEFINITIONS.map((t: any) => t.function.name);
    const { sharedTools } = await import('../src/tools/index.ts');
    const { memoTools } = await import('../src/tools/memos.ts');
    const { journalTools } = await import('../src/tools/journal.ts');
    const shared = [...Object.keys(sharedTools), ...Object.keys(memoTools), ...Object.keys(journalTools)];
    // browser (WebMCP): one loop over every app tool, plus the UI-only tools by name; all read the shared description + schema
    const uiOnly = [...registry.matchAll(/<BrowserTool name="([a-z_]+)"/g)].map(m => m[1]!);
    assert.ok(registry.includes('APP_TOOL_NAMES.map(') && /description: toolDescription\(name\),\s*inputSchema: toolSchema\(name\)/.test(registry), 'the registry registers every app tool by one loop, from the contract');
    assert.deepEqual(uiOnly.filter(n => shared.includes(n)), [], 'a shared tool is never registered by hand too');
    assert.deepEqual(defs.filter((n: string) => !uiOnly.includes(n) && !shared.includes(n)), [], 'every tool is a browser tool');
    assert.deepEqual(uiOnly.filter(n => !defs.includes(n)), [], 'no browser-only tool names');
    // WebMCP is web only and real only (D14, D124): no polyfill, the registry loads lazily behind browserHasWebMCP
    assert.ok(!fs.existsSync(new URL('../src/utils/webmcpPolyfill.ts', import.meta.url)) && !read('../src/main.tsx').includes('webmcp'), 'no WebMCP polyfill');
    assert.ok(/const SharedToolRegistry = safeLazy\(\(\) => import\('\.\/features\/ai\/SharedToolRegistry'\)\)/.test(app) && app.includes('{WEBMCP && ') && !runner.includes('useWebMCP'), 'registry is lazy and gated; the runner registers nothing');
    assert.ok(read('../src/features/ai/webmcpSupport.ts').includes("!(window as unknown as {__WHATCHADOIN_HOST__?: unknown}).__WHATCHADOIN_HOST__"), 'never inside the Obsidian plugin');
    // MCP + whatchadoin_ai
    assert.ok(mcp.includes('Object.entries(sharedTools)') && mcp.includes('Object.entries(memoTools)') && mcp.includes('Object.entries(journalTools)'), 'MCP registers every shared tool');
    assert.ok(runner.includes('if (isAppTool(name)) return executeAppTool(name, args);') && uiOnly.every(n => runner.includes(`'${n}'`)), 'whatchadoin_ai runs every tool (shared + UI-only) through useAppTools');
    assert.ok(shared.includes('set_life_area'), 'life area tools are shared');
    assert.deepEqual(shared.filter(n => !defs.includes(n)), [], 'every shared tool is in the contract (AI can call it)');
    assert.deepEqual(defs.filter((n: string) => !mcp.includes(`handlers['${n}']`) && !shared.includes(n)), [], 'every shared tool has an MCP handler');
    // a required input missing from the properties makes Gemini refuse every request (found 2026-12-22: add_timelog 'startTime')
    const { agentToolDefinitions } = await import('../src/features/ai/agentTools.ts');
    const badRequired = [...AI_TOOL_DEFINITIONS, ...agentToolDefinitions(true)].flatMap((t: any) => (t.function.parameters.required ?? []).filter((r: string) => !(r in (t.function.parameters.properties ?? {}))).map((r: string) => `${t.function.name}.${r}`));
    assert.deepEqual(badRequired, [], 'every required input is a declared property');
    ok(`tool contract: ${defs.length} tools identical across MCP, browser (WebMCP, web only) and whatchadoin_ai`);
}

console.log(`\nverify-ai-bridge: ${passedCount()} checks passed`);

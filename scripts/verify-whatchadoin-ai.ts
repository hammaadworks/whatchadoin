/**
 * whatchadoin_ai (chat + Talk) rules, no network: one tool call runs once, fresh state per model call, the tool-step cap,
 * bad arguments, Undo, Public Mode, Safe/Direct note writes, the private-memo switch, goal rescan, Talk converters and
 * count batching.   Run: npx tsx scripts/verify-whatchadoin-ai.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fakeBrowser, ok, passedCount } from './_harness.ts';

let disk: string | null = null;
fakeBrowser({ host: { read: async () => disk, write: async (j: string) => { disk = j; } } });

const { storageManager } = await import('../src/services/storageManager.ts');
const { createDefaultState } = await import('../src/types/schema.ts');
const { executeAppTool } = await import('../src/services/sharedTools.ts');
const { runTurn, parseArgs } = await import('../src/features/ai/agentLoop.ts');
const { createToolRunner } = await import('../src/features/ai/aiToolRunner.ts');
const { plannerSummary, systemPrompt, MAX_TOOL_ROUNDS } = await import('../src/features/ai/agentContext.ts');
const { diffState, revertChanges } = await import('../src/features/ai/stateUndo.ts');
const { publicState } = await import('../src/utils/publicState.ts');
const { defaultAgentSettings } = await import('../src/services/agentSettings.ts');
const { todayYmd } = await import('../src/utils/localDate.ts');

const st: any = createDefaultState();
storageManager.setState(st, false);
const today = todayYmd();
const settings = defaultAgentSettings();
const call = (id: string, name: string, args: unknown) => ({ id, type: 'function' as const, function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } });
const toolReply = (...calls: ReturnType<typeof call>[]) => ({ type: 'tool_call' as const, message: { role: 'assistant' as const, content: null, tool_calls: calls }, toolCalls: calls });
const textReply = (t: string) => ({ type: 'text' as const, message: { role: 'assistant' as const, content: t } });

// ---- A.3: one tool call runs exactly once (no BroadcastChannel copies) ------------------------------------------------
{
    let runs = 0;
    const exec = async (n: string, a: Record<string, unknown>) => { runs++; return executeAppTool(n, a); };
    const run = createToolRunner({ executeTool: exec, publicMode: false, settings, notify: false });
    const replies = [toolReply(call('c1', 'add_quick_task', { name: 'Buy dates' })), textReply('Added.')];
    const res = await runTurn([{ role: 'user', content: 'add buy dates' }], { send: async () => replies.shift()!, run });
    assert.equal(runs, 1);
    assert.equal(storageManager.getState().tasks.quick.filter((t: any) => t.name === 'Buy dates').length, 1);
    assert.equal(res.stopped, false);
    const src = (p: string) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
    for (const f of ['App.tsx', 'components/WhatchadoinAI.tsx', 'main.tsx']) assert.ok(!/BroadcastChannel|popped_out|'\/ai'/.test(src(f)), `${f}: no channel, no pop-out`);
    ok('one tool call runs exactly once, in this tab only (no BroadcastChannel, no pop-out window)');
}

// ---- A.4: the model sees fresh state at every call --------------------------------------------------------------------
{
    const prompts: string[] = [];
    const run = createToolRunner({ executeTool: executeAppTool, publicMode: false, settings, notify: false });
    const replies = [toolReply(call('c2', 'add_quick_task', { name: 'Fresh one' })), textReply('ok')];
    await runTurn([{ role: 'user', content: 'x' }], {
        send: async () => { prompts.push(systemPrompt({ settings, instructions: [], vault: false, summary: plannerSummary(storageManager.getState(), today, false) })); return replies.shift()!; },
        run,
    });
    const tasks = (p: string) => JSON.parse(p.slice(p.indexOf('{', p.indexOf('Planner summary')))).openTasks;
    assert.equal(tasks(prompts[1]!), tasks(prompts[0]!) + 1, 'second call sees the task the first call added');
    const ui = fs.readFileSync(new URL('../src/components/WhatchadoinAI.tsx', import.meta.url), 'utf8');
    assert.ok(/send: \(msgs, toolsOff\) => sendToProvider\(msgs, systemPrompt\(\{[\s\S]*plannerSummary\(storageManager\.getState\(\)/.test(ui), 'the chat builds the summary inside send');
    ok('state freshness: every model call gets a summary read from the store just then');
}

// ---- A.5: small context ------------------------------------------------------------------------------------------------
{
    const s: any = storageManager.getState();
    s.goals.money = [{ id: 'm1', name: 'Secret fund', cost: 99999 }];
    const p = systemPrompt({ settings, instructions: [{ path: 'AGENTS.md', text: 'Be kind.', truncated: true }], vault: true, summary: plannerSummary(s, today, false) });
    assert.ok(!p.includes('Secret fund') && !p.includes('99999'), 'money only through read tools');
    assert.match(p, /<instructions file="AGENTS.md">\nBe kind\.\n\[cut here/);
    assert.match(p, /You are whatchadoin_ai/);
    ok('compact context: no money or memo text, instruction files with a cut note, the AI name');
}

// ---- A.6: tool-step cap --------------------------------------------------------------------------------------------------
{
    let runs = 0, offCalls = 0;
    const res = await runTurn([{ role: 'user', content: 'loop' }], {
        send: async (_m, off) => { if (off) { offCalls++; return textReply('Stopping.'); } return toolReply(call(`k${runs}`, 'read_quotes', {})); },
        run: async () => { runs++; return { ok: true, content: '{}', label: 'read' }; },
    });
    assert.equal(runs, MAX_TOOL_ROUNDS);
    assert.equal(offCalls, 1);
    assert.equal(res.stopped, true);
    assert.equal(res.messages.at(-1)!.content, 'Stopping.');
    ok(`step cap: ${MAX_TOOL_ROUNDS} tool rounds, then one call with tools off and the turn says it stopped`);
}

// ---- A.7: robustness -------------------------------------------------------------------------------------------------------
{
    assert.ok('error' in parseArgs('{oops'));
    assert.deepEqual(parseArgs(''), { args: {} });
    let runs = 0;
    const replies = [toolReply(call('b1', 'add_quick_task', '{not json')), textReply('fixed')];
    const res = await runTurn([{ role: 'user', content: 'x' }], { send: async () => replies.shift()!, run: async () => { runs++; return { ok: true, content: '', label: '' }; } });
    assert.equal(runs, 0);
    assert.match(res.messages.find(m => m.role === 'tool')!.content!, /^Error: the arguments were not valid JSON/);
    const run = createToolRunner({ executeTool: executeAppTool, publicMode: false, settings, notify: false });
    const bad = await run('toggle_goal', { goalId: 'nope' });
    assert.equal(bad.ok, false);
    assert.ok(!bad.label.includes('\n') && bad.content.startsWith('Error:'));
    ok('bad arguments and failing tools become one plain error line, never a crashed turn');
}

// ---- A.7: Undo for every planner write ---------------------------------------------------------------------------------------
{
    const run = createToolRunner({ executeTool: executeAppTool, publicMode: false, settings, notify: false });
    const a = await run('add_quick_task', { name: 'Undo me' });
    const b = await run('add_quick_task', { name: 'Keep me' });
    assert.ok(a.undo && b.undo);
    a.undo!();
    const names = storageManager.getState().tasks.quick.map((t: any) => t.name);
    assert.ok(!names.includes('Undo me') && names.includes('Keep me'), 'undo takes back only its own change');
    const before = { x: { a: 1, list: [{ id: 'p', v: 1 }, { id: 'q', v: 2 }] }, updatedAt: '1' };
    const after = { x: { a: 2, list: [{ id: 'q', v: 3 }, { id: 'r', v: 9 }] }, updatedAt: '2' };
    const ch = diffState(before, after);
    assert.deepEqual(revertChanges(after, ch).state, { ...before, updatedAt: '2' });
    const moved = { x: { a: 5, list: after.x.list } };
    const r = revertChanges(moved, ch);
    assert.equal(r.conflicts, 1, 'a leaf changed since is left alone');
    assert.equal((r.state as any).x.a, 5);
    ok('Undo reverts only the leaves a tool changed; a leaf changed since is left alone');
}

// ---- A.5: Public Mode ----------------------------------------------------------------------------------------------------------
{
    storageManager.updateState((s: any) => ({ ...s, tasks: { quick: [{ id: 't-pub', name: 'Public task', isPublic: true }, { id: 't-priv', name: 'Private task' }] } }));
    const pub = publicState(storageManager.getState());
    assert.deepEqual(pub.tasks.quick.map((t: any) => t.id), ['t-pub']);
    assert.equal(plannerSummary(storageManager.getState(), today, true).openTasks, 1);
    const run = createToolRunner({ executeTool: executeAppTool, publicMode: true, settings, notify: false });
    const read = await run('read_quick_tasks', {});
    assert.ok(read.content.includes('Public task') && !read.content.includes('Private task'), 'reads see public items only');
    const tick = await run('toggle_quick_task', { taskId: 't-priv' });
    assert.equal(tick.ok, false);
    assert.match(tick.label, /Public Mode/);
    assert.ok(!storageManager.getState().tasks.quick.find((t: any) => t.id === 't-priv').completed, 'a private item is never changed');
    assert.equal((await run('toggle_quick_task', { taskId: 't-pub' })).ok, true);
    ok('Public Mode: context and reads show public items only; writes reach public items only');
}

{ // review 9 (D142): Public Mode quote writes touch only what the public view found
    storageManager.updateState((s: any) => ({ ...s, quoteCollections: [{ id: 'cs', name: 'Secret' }, { id: 'cl', name: 'Life' }],
        quotes: [{ id: 'qp', text: 'Keep going', collectionId: 'cl', isPublic: true }, { id: 'qx', text: 'keep', collectionId: 'cs' }, { id: 'qy', text: 'Hidden line', collectionId: 'cs' }] }));
    const run = createToolRunner({ executeTool: executeAppTool, publicMode: true, settings, notify: false });
    // "keep" is the exact text of a PRIVATE quote; on the public view it only matches "Keep going" by substring
    assert.equal((await run('delete_quote', { text: 'keep' })).ok, true);
    assert.deepEqual(storageManager.getState().quotes.map((q: any) => q.id), ['qx', 'qy'], 'the public quote went; the private one with that exact text stayed');
    // an add whose text matches a private quote never answers with it, and starts public
    const added = await run('add_quote', { text: 'Hidden line' });
    assert.ok(added.ok && !added.content.includes('Secret') && !added.content.includes('"qy"'), 'nothing private in the answer');
    const mine = storageManager.getState().quotes.filter((q: any) => q.text === 'Hidden line');
    assert.equal(mine.length, 2);
    assert.equal(mine.find((q: any) => q.id !== 'qy').isPublic, true);
    assert.equal((await run('add_quote', { text: 'x', clientId: 'qx' })).ok, false, 'a clientId naming a private quote is refused');
    assert.equal((await run('edit_quote', { quote: 'hidden line', text: 'Renamed' })).ok, true);
    assert.equal(storageManager.getState().quotes.find((q: any) => q.id === 'qy').text, 'Hidden line', 'an edit by text reaches the public one only');
    assert.match((await run('delete_quote_collection', { collection: 'Life' })).label, /Public Mode/);
}
ok('review 9: Public Mode quote delete/edit go by the id the public view found; adds never dedupe against private quotes');

// ---- C/D: Safe and Direct mode in the plugin (NoteWriteEngine on an in-memory vault) --------------------------------
{
    const { NoteWriteEngine, cleanVaultPath } = await import('../obsidian-plugin/agentVault.ts');
    const files = new Map<string, string>([['wiki/Hajj.md', 'v1'], ['raw/Source.md', 'immutable'], ['whatchadoin_ai/Inbox.md', 'a']]);
    let n = 0;
    const io = {
        exists: (p: string) => files.has(p),
        read: async (p: string) => { if (!files.has(p)) throw new Error('missing'); return files.get(p)!; },
        write: async (p: string, t: string) => { files.set(p, t); },
        trash: async (p: string) => { files.delete(p); },
        rename: async (a: string, b: string) => { files.set(b, files.get(a)!); files.delete(a); },
        unlinkMemo: async (p: string) => { files.set(p, files.get(p)!.replace(/^---[\s\S]*?---\n/, '')); },
        now: () => new Date('2026-12-22T10:05:00'),
        newId: () => `id${++n}abcdef`,
    };
    const rules = { mode: 'safe' as 'safe' | 'direct', aiFolder: 'whatchadoin_ai', readOnlyFolders: ['raw'] };
    const eng = new NoteWriteEngine(io, () => rules);

    const p1 = await eng.write({ path: 'wiki/Hajj.md', text: 'v2', why: 'add the date' });
    assert.equal(p1.status, 'proposed');
    assert.equal(files.get('wiki/Hajj.md'), 'v1', 'Safe mode never changes a note outside the AI folder');
    assert.ok(p1.proposal!.startsWith('whatchadoin_ai/Proposals/2026-12-22 1005 Hajj') && files.get(p1.proposal!)!.includes('[[wiki/Hajj]]') && files.get(p1.proposal!)!.includes('add the date'));
    assert.equal((await eng.write({ path: 'whatchadoin_ai/Inbox.md', text: 'b', why: 'x' })).status, 'applied');
    assert.equal(files.get('whatchadoin_ai/Inbox.md'), 'b', 'inside the AI folder it writes');
    const made = await eng.write({ path: 'wiki/New.md', text: 'hi', create: true, why: 'x' });
    assert.equal(made.path, 'whatchadoin_ai/New.md', 'Safe mode: a new note is made inside the AI folder');
    for (const mode of ['safe', 'direct'] as const) {
        rules.mode = mode;
        const r = await eng.write({ path: 'raw/Source.md', text: 'changed', why: 'x' });
        assert.equal(r.status, 'refused');
        assert.equal(files.get('raw/Source.md'), 'immutable', `read-only folder untouched in ${mode} mode`);
    }
    assert.equal(cleanVaultPath('../outside.md'), null);
    assert.equal(cleanVaultPath('a/./b.md'), null);
    assert.equal((await eng.write({ path: '../../etc/x.md', text: 'x', why: 'x' })).status, 'refused');
    ok('Safe mode: a change outside the AI folder is refused and written as a proposal; read-only folders and vault escapes refused in both modes');

    rules.mode = 'direct';
    const d1 = await eng.write({ path: 'wiki/Hajj.md', text: 'v2', why: 'add the date' });
    assert.equal(d1.status, 'applied');
    assert.equal(files.get('wiki/Hajj.md'), 'v2');
    assert.ok(d1.changeId && files.has(`whatchadoin_ai/changes/${d1.changeId}.json`));
    assert.match(files.get('whatchadoin_ai/Change log.md')!, /Edited \[\[wiki\/Hajj\]\] · add the date · change `id1abcd/);
    assert.equal(await eng.undo(d1.changeId), `Undid change ${d1.changeId}.`);
    assert.equal(files.get('wiki/Hajj.md'), 'v1', 'Undo restores the earlier text');
    assert.match(await eng.undo(d1.changeId), /already undone/);
    const d2 = await eng.write({ path: 'wiki/Hajj.md', text: 'v3', why: 'x' });
    files.set('wiki/Hajj.md', 'edited by hand');
    assert.match(await eng.undo(d2.changeId), /^Not undone: .* changed since/);
    assert.equal(files.get('wiki/Hajj.md'), 'edited by hand', 'Undo never overwrites a later edit');
    const d3 = await eng.write({ path: 'wiki/Hajj.md', rename: 'Hajj 2027', why: 'rename' });
    assert.equal(d3.path, 'wiki/Hajj 2027.md');
    await eng.undo(d3.changeId);
    assert.ok(files.has('wiki/Hajj.md') && !files.has('wiki/Hajj 2027.md'), 'a rename undoes too');
    ok('Direct mode: every change is logged with an Undo; Undo is refused when the note changed since');
}

// ---- D (web): Safe and Direct mode on JSON memos ------------------------------------------------------------------------
{
    const { jsonNoteWriter } = await import('../src/services/agentVault.ts');
    const s0: any = createDefaultState();
    s0.plans.lifePlans = [{ id: 'm1', name: 'Groceries', content: 'milk', isLife: true }];
    let state = s0;
    let k = 0;
    const safe = jsonNoteWriter({ ...settings, mode: 'safe' }, () => state, (x) => { state = x; }, () => `w${++k}`);
    const r = await safe.write({ path: 'Groceries', text: 'milk, dates', why: 'add dates' });
    assert.equal(r.status, 'proposed');
    assert.equal(state.plans.lifePlans.find((n: any) => n.id === 'm1').content, 'milk');
    const folder = state.plans.lifeFolders.find((f: any) => f.name === 'whatchadoin_ai'); // web: a flat JSON folder name (D148)
    assert.ok(folder && state.plans.lifePlans.some((n: any) => n.folderId === folder.id && n.name === 'Proposal · Groceries'));
    const cap = await safe.capture('Remember', 'call the plumber');
    assert.equal(state.plans.lifePlans.find((n: any) => n.id === cap).folderId, folder.id);
    const direct = jsonNoteWriter({ ...settings, mode: 'direct' }, () => state, (x) => { state = x; }, () => `w${++k}`);
    const e = await direct.write({ path: 'groceries', text: 'milk, dates', why: 'add dates' });
    assert.equal(e.status, 'applied');
    assert.equal(state.plans.lifePlans.find((n: any) => n.id === 'm1').content, 'milk, dates');
    assert.ok(state.plans.lifePlans.find((n: any) => n.name === 'Change log').content.includes(`change ${e.changeId}`));
    assert.equal(await direct.undo(e.changeId!), `Undid change ${e.changeId}.`);
    assert.equal(state.plans.lifePlans.find((n: any) => n.id === 'm1').content, 'milk');
    ok('web: Safe mode writes captures and proposals as memos in a whatchadoin_ai folder; Direct mode edits memos with a change log + Undo');
}

// ---- E: the private-memo switch ---------------------------------------------------------------------------------------------
{
    storageManager.updateState((s: any) => ({ ...s, plans: { ...s.plans, lifePlans: [
        { id: 'pv', name: 'Diary', content: 'very private text', isLife: true },
        { id: 'pb', name: 'Public list', content: 'shared text', isLife: true, isPublic: true },
    ] } }));
    const off = createToolRunner({ executeTool: executeAppTool, publicMode: false, settings: { ...settings, agentsReadPrivateMemos: false }, notify: false });
    const r1 = await off('read_memos', { isLife: true });
    assert.ok(r1.content.includes('Diary') && !r1.content.includes('very private text') && r1.content.includes('private memo; access is off'), 'OFF: name visible, text closed');
    assert.ok(r1.content.includes('shared text'));
    const on = createToolRunner({ executeTool: executeAppTool, publicMode: false, settings, notify: false });
    assert.ok((await on('read_memos', { isLife: true })).content.includes('very private text'), 'ON (default): readable, no reload');
    const pub = createToolRunner({ executeTool: executeAppTool, publicMode: true, settings, notify: false });
    assert.ok(!(await pub('read_memos', { isLife: true })).content.includes('very private text'), 'Public Mode closes private memos too');
    // plugin: every vault read op goes through the hard filter
    const main = fs.readFileSync(new URL('../obsidian-plugin/main.ts', import.meta.url), 'utf8');
    for (const op of ['vaultSearch', 'vaultRead', 'vaultList', 'vaultBacklinks', 'vaultChanged']) {
        const body = main.slice(main.indexOf(`    ${op === 'vaultList' || op === 'vaultBacklinks' ? '' : 'async '}${op}(req: unknown)`), main.indexOf(`    ${op === 'vaultList' || op === 'vaultBacklinks' ? '' : 'async '}${op}(req: unknown)`) + 1500);
        assert.ok(body.includes('this.hides(req)'), `${op} applies the private-memo filter`);
    }
    assert.ok(main.includes("hidePrivate === true") && main.includes('!this.settings.agentsReadPrivateMemos'), 'the plugin setting wins; the app can only add hiding');
    assert.ok(main.includes("id: 'toggle-private-memos'") && main.includes("op: 'agentChanged'"), 'command palette toggle, and the app is told at once');
    ok('private-memo switch: OFF closes private memo text in every memo/vault read (names stay); ON reads; Public Mode closes too');
}

{
    const { normalizeAgentSettings } = await import('../src/services/agentSettings.ts');
    assert.deepEqual(normalizeAgentSettings(null), defaultAgentSettings());
    const n2 = normalizeAgentSettings({ name: '  ', mode: 'weird', agentsReadPrivateMemos: 'no', instructionFiles: null, readOnlyFolders: ['raw', 3] });
    assert.equal(n2.name, 'whatchadoin_ai');
    assert.equal(n2.mode, 'safe');
    assert.equal(n2.agentsReadPrivateMemos, true, 'only an explicit false turns it off (default ON)');
    assert.equal(n2.instructionFiles, null);
    assert.deepEqual(n2.readOnlyFolders, ['raw']);
    ok('agent settings: defaults whatchadoin_ai, Safe, private memos readable; junk cleaned');
}

// ---- F: goal rescan (dedupe, do-not-re-add, changed notes only, Undo) ----------------------------------------------------
{
    const { rescanGoals, parseFoundGoals } = await import('../src/features/ai/goalRescan.ts');
    const { loadState } = await import('../src/utils/loadState.ts');
    storageManager.updateState((s: any) => ({ ...s, goals: { life: [{ id: 'g-hajj', name: 'Perform Hajj' }], money: [] } }));
    assert.deepEqual(parseFoundGoals('Here:\n```json\n[{"name":"A","type":"life"},{"name":"","type":"life"},{"name":"B","type":"weird"}]\n```').map(g => g.name), ['A']);
    const sinces: number[] = [];
    let answer = '[]';
    const opts = (extra = {}) => ({ profile: { id: 'x', name: 'x', provider: 'openai', model: 'm', apiKey: 'k' }, settings, publicMode: false, notify: false,
        notes: async (since: number) => { sinces.push(since); return [{ path: 'wiki/goals.md', text: 'I want to perform hajj, learn Arabic and save 5000.' }]; },
        ask: async (prompt: string) => { assert.match(prompt, /Perform Hajj/); return answer; }, ...extra });
    answer = JSON.stringify([
        { name: 'perform  hajj', type: 'life' }, { name: 'Learn Arabic', type: 'life', desc: 'read the Quran in Arabic' },
        { name: 'Emergency fund', type: 'money', cost: 5000 }, { name: 'learn arabic', type: 'routine' },
    ]);
    const r1 = await rescanGoals(opts());
    assert.deepEqual(r1.added, ['Learn Arabic', 'Emergency fund'], 'an existing goal and a repeat are skipped');
    const st1: any = storageManager.getState();
    assert.equal(st1.goals.money.find((g: any) => g.name === 'Emergency fund').cost, 5000);
    assert.equal(sinces[0], 0, 'first rescan reads every note');
    const gr = st1.settings.goalRescan;
    assert.ok(gr.lastRescanAt && gr.added.length === 2);
    assert.deepEqual(loadState(JSON.parse(JSON.stringify(st1))).settings.goalRescan, gr, 'the loader keeps it');
    const arabic = st1.goals.life.find((g: any) => g.name === 'Learn Arabic');
    await executeAppTool('delete_goal', { goalId: arabic.id });
    answer = JSON.stringify([{ name: 'Learn Arabic', type: 'life' }, { name: 'Walk daily', type: 'routine' }]);
    const r2 = await rescanGoals(opts());
    assert.deepEqual(r2.added, ['Walk daily'], 'a goal the user deleted is never re-added');
    assert.equal(sinces[1], Date.parse(gr.lastRescanAt), 'later rescans read only notes changed since the last one');
    assert.ok(storageManager.getState().settings.goalRescan!.doNotReAdd.includes('learn arabic'));
    r2.undo!();
    assert.ok(!storageManager.getState().routines[0].routineGoals!.some((g: any) => g.name === 'Walk daily'), 'Undo removes what the rescan added');
    const r3 = await rescanGoals(opts({ notes: async () => [] }));
    assert.equal(r3.message, 'No notes changed since the last rescan.');
    const rs = (await executeAppTool('read_state', {})) as any;
    assert.ok(Array.isArray(rs.goalRescan.doNotReAdd), 'MCP/assistant read_state shows the rescan state');
    ok('goal rescan: adds new goals by type, skips existing and repeated ones, never re-adds deleted ones, reads only changed notes, Undo');
}

// ---- G: Talk schema converters, count batching, spoken yes, profile choice ------------------------------------------------
{
    const { toGeminiDeclarations, toOpenAIRealtimeTools, toGeminiSchema } = await import('../src/features/talk/schema.ts');
    const { AI_TOOL_DEFINITIONS } = await import('../src/features/ai/toolDefinitions.ts');
    const { agentToolDefinitions } = await import('../src/features/ai/agentTools.ts');
    const tools = [...AI_TOOL_DEFINITIONS, ...agentToolDefinitions(true)];
    const g = toGeminiDeclarations(tools);
    assert.equal(g.length, tools.length);
    const walk = (x: any, path: string) => {
        assert.ok(/^[A-Z]+$/.test(x.type), `${path}: upper-case type`);
        if (x.type === 'OBJECT') { assert.ok(Object.keys(x.properties).length > 0, `${path}: no empty object`); for (const [k, v] of Object.entries(x.properties)) walk(v, `${path}.${k}`); }
        if (x.type === 'ARRAY') walk(x.items, `${path}[]`);
        for (const k of Object.keys(x)) assert.ok(['type', 'description', 'enum', 'items', 'properties', 'required'].includes(k), `${path}: ${k} not sent to Gemini`);
    };
    for (const d of g) { assert.equal(d.behavior, 'BLOCKING'); if (d.parameters) walk(d.parameters, d.name); }
    const uc = g.find(d => d.name === 'update_counter')!;
    assert.deepEqual(uc.parameters!.required, ['delta']);
    assert.equal(g.find(d => d.name === 'read_state')!.parameters, undefined, 'a tool without inputs sends no parameters');
    assert.ok(g.find(d => d.name === 'delete_habit')!.parameters!.properties.confirm, 'destructive tools take confirm');
    assert.equal(toGeminiSchema({ type: 'object', properties: { m: { type: 'object' } } }), null);
    assert.deepEqual(toGeminiSchema({ type: 'array' }), { type: 'ARRAY', items: { type: 'STRING' } });
    const oa = toOpenAIRealtimeTools(tools);
    assert.deepEqual(Object.keys(oa[0]!).sort(), ['description', 'name', 'parameters', 'type']);
    assert.equal(oa.find(t => t.name === 'update_counter')!.parameters, AI_TOOL_DEFINITIONS.find((t: any) => t.function.name === 'update_counter')!.function.parameters);
    ok(`Talk schemas: ${g.length} tools as Gemini declarations (upper-case, no empty objects, BLOCKING) and OpenAI Realtime tools`);

    const { geminiSetup, geminiCloseMessage } = await import('../src/features/talk/geminiLive.ts');
    const setup = geminiSetup({ model: 'gemini-live-1', instructions: 'hi', tools: g }).setup;
    assert.equal(setup.model, 'models/gemini-live-1');
    assert.deepEqual(setup.generationConfig.responseModalities, ['AUDIO']);
    assert.ok('inputAudioTranscription' in setup && 'outputAudioTranscription' in setup);
    assert.match(geminiCloseMessage(1007, 'API key not valid. Please pass a valid API key.'), /rejected the key/);
    const { openaiSession } = await import('../src/features/talk/openaiRealtime.ts');
    assert.equal(openaiSession({ model: 'gpt-realtime-2.1', instructions: 'x', tools: oa }).type, 'realtime');
    ok('Gemini setup message and OpenAI session config carry model, voice, instructions, tools and transcripts');
}
{
    const { createYesGate } = await import('../src/features/talk/yesGate.ts');
    const gate = createYesGate();
    gate.userTurnBegan(); // the user asks
    assert.equal(await gate.check('delete_habit', { name: 'Walk' }), 'Delete "Walk"?');
    gate.userTurnBegan(); gate.heard('what is lagging');
    assert.ok(await gate.check('delete_habit', { name: 'Walk', confirm: true }), 'confirm: true alone is never a yes');
    gate.userTurnBegan(); gate.heard('yes please');
    assert.equal(await gate.check('delete_habit', { name: 'Walk', confirm: true }), null);
    assert.ok(await gate.check('delete_habit', { name: 'Walk' }), 'a yes counts once');
    gate.userTurnBegan(); gate.heard('no, wait');
    assert.ok(await gate.check('delete_habit', { name: 'Walk' }));
    const run = createToolRunner({ executeTool: executeAppTool, publicMode: false, settings, notify: false, needsYes: createYesGate().check });
    const r = await run('delete_quick_task', { taskId: 't-pub' });
    assert.equal(r.ok, false);
    assert.match(r.content, /spoken yes/);
    assert.ok(storageManager.getState().tasks.quick.some((t: any) => t.id === 't-pub'), 'nothing deleted before the yes');
    ok('spoken yes: a delete in Talk waits for a yes in a later user turn; a no or another topic keeps it waiting');
}
{
    const { pickTalkProfile } = await import('../src/features/talk/talkProfile.ts');
    const P = (id: string, provider: string, apiKey = 'k') => ({ id, name: id, provider, model: 'm', apiKey });
    assert.equal((pickTalkProfile({ activeProfileId: 'c', profiles: [P('c', 'anthropic'), P('g', 'gemini')] }) as any).provider, 'gemini');
    assert.equal((pickTalkProfile({ activeProfileId: 'o', profiles: [P('g', 'gemini'), P('o', 'openai')] }) as any).model, 'gpt-realtime-2.1');
    assert.match((pickTalkProfile({ activeProfileId: 'c', profiles: [P('c', 'anthropic')] }) as any).problem, /Gemini or OpenAI key/);
    assert.match((pickTalkProfile({ activeProfileId: 'g', profiles: [P('g', 'gemini', '')] }) as any).problem, /Add a Gemini or OpenAI key/);
    const { resampleToPcm16, pcm16ToBase64, base64ToPcm16 } = await import('../src/features/talk/audio.ts');
    const pcm = resampleToPcm16(new Float32Array(48000).fill(0.5), 48000, 16000);
    assert.equal(pcm.length, 16000);
    assert.equal(pcm[100], Math.round(0.5 * 32767));
    assert.deepEqual([...base64ToPcm16(pcm16ToBase64(new Int16Array([1, -2, 32767])))], [1, -2, 32767]);
    ok('Talk picks a Gemini/OpenAI profile (Claude-only and no key get one plain sentence); 48 kHz mic → 16 kHz PCM');
}

// ---- C/D/E end to end in plugin shape: the runner → host bridge (vault ops) → NoteWriteEngine ------------------------
{
    const { NoteWriteEngine } = await import('../obsidian-plugin/agentVault.ts');
    const files = new Map<string, string>([
        ['wiki/Plan.md', '---\nwhatchadoin-memo: ["life"]\n---\nold body'],
        ['wiki/Secret.md', '---\nwhatchadoin-memo: ["life"]\n---\nsecret body'],
    ]);
    const io = {
        exists: (p: string) => files.has(p), read: async (p: string) => files.get(p)!, write: async (p: string, t: string) => { files.set(p, t); },
        trash: async (p: string) => { files.delete(p); }, rename: async (a: string, b: string) => { files.set(b, files.get(a)!); files.delete(a); },
        unlinkMemo: async () => {}, now: () => new Date('2026-12-22T11:00:00'), newId: () => 'cafebabe0000',
    };
    const rules = { mode: 'safe' as 'safe' | 'direct', aiFolder: 'whatchadoin_ai', readOnlyFolders: [] as string[] };
    const eng = new NoteWriteEngine(io, () => rules);
    let pluginSwitchOn = true;
    const priv = (p: string) => p === 'wiki/Secret.md';
    const host = (globalThis as any).window.__WHATCHADOIN_HOST__;
    host.vault = {
        instructions: async () => [{ path: 'AGENTS.md', text: 'be kind', truncated: false }],
        read: async ({ path, hidePrivate }: any) => { if ((hidePrivate || !pluginSwitchOn) && priv(path)) throw new Error('This is a private memo; access is off.'); return { path, text: files.get(path)! }; },
        search: async () => [], list: async () => ({ folders: [], notes: [] }), backlinks: async () => [], changed: async () => [],
        write: (r: any) => eng.write(r), capture: async (r: any) => ({ path: await eng.capture(r.title, r.text) }), undo: (id: string) => eng.undo(id),
    };
    host.memos = {
        list: async () => [...files.keys()].filter(p => p.startsWith('wiki/')).map(p => ({ path: p, name: p.slice(5, -3), scopes: ['life'], ctime: 0, mtime: 0 })),
        config: async () => ({ memoFolder: 'whatchadoin_memo', aiFolder: 'whatchadoin_ai', editMemosIn: 'whatchadoin' }),
    };
    const run = createToolRunner({ executeTool: executeAppTool, publicMode: false, settings: { ...settings, mode: 'safe' }, notify: false });
    const e1 = await run('edit_memo', { name: 'Plan', content: 'new body' });
    assert.match(e1.label, /Safe mode: "wiki\/Plan.md" was not changed/);
    assert.equal(files.get('wiki/Plan.md'), '---\nwhatchadoin-memo: ["life"]\n---\nold body', 'Safe mode through the bridge: the memo is untouched');
    assert.ok([...files.keys()].some(k => k.startsWith('whatchadoin_ai/Proposals/')));
    const c1 = await run('capture_note', { title: 'Remember', text: 'buy dates' });
    assert.equal(files.get('whatchadoin_ai/Remember.md'), 'buy dates', c1.label);
    rules.mode = 'direct';
    const runD = createToolRunner({ executeTool: executeAppTool, publicMode: false, settings: { ...settings, mode: 'direct' }, notify: false });
    const e2 = await runD('edit_memo', { name: 'Plan', content: 'new body' });
    assert.equal(files.get('wiki/Plan.md'), '---\nwhatchadoin-memo: ["life"]\n---\nnew body', 'Direct: body changed, frontmatter kept');
    assert.ok(e2.undo);
    e2.undo!();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(files.get('wiki/Plan.md'), '---\nwhatchadoin-memo: ["life"]\n---\nold body', 'Direct Undo through the bridge');
    pluginSwitchOn = false;
    const r1 = await runD('read_memos', {});
    assert.ok(r1.content.includes('Secret') && !r1.content.includes('secret body'), 'plugin switch OFF: the memo name shows, its text does not');
    const r2 = await runD('vault_read', { path: 'wiki/Secret.md' });
    assert.equal(r2.ok, false);
    assert.match(r2.content, /private memo; access is off/);
    const { loadTurnContext } = await import('../src/features/ai/turnContext.ts');
    host.agent = { get: async () => ({ name: 'Hazel helper', mode: 'direct', agentsReadPrivateMemos: false }), set: async (p: any) => p };
    const tc = await loadTurnContext();
    assert.equal(tc.settings.name, 'Hazel helper');
    assert.deepEqual(tc.instructions.map(f => f.path), ['AGENTS.md'], 'instruction files come from the plugin');
    delete host.vault; delete host.memos; delete host.agent;
    ok('plugin shape: memo edits go through the bridge (Safe → proposal, Direct → logged edit + Undo), captures land in the AI folder, the plugin switch closes private memos, settings + instruction files read from the plugin');
}

// ---- review fixes 2026-12-22 (one regression test per finding) -----------------------------------------------------------
{ // R1 + re-review 1: one message's update_counter calls are merged (sum counters only), through Talk's real handler
    const { makeToolHandler } = await import('../src/features/talk/talkSession.ts');
    storageManager.updateState((s: any) => ({ ...s, counters: [
        { id: 'c-sum', name: 'Pushups', cadence: 'daily', targetCount: 100, todayCount: 0, createdAt: 0 },
        { id: 'c-best', name: 'Pull-up sets', cadence: 'daily', targetCount: 0, todayCount: 0, measure: 'best', entries: [], createdAt: 0 },
    ] }));
    let writes = 0;
    const exec = async (n: string, a: Record<string, unknown>) => { if (n === 'update_counter') writes++; return executeAppTool(n, a); };
    const runner = createToolRunner({ executeTool: exec, publicMode: false, settings, notify: false });
    const actions: string[] = [];
    const handle = makeToolHandler(runner, () => storageManager.getState().counters, o => actions.push(o.label));
    const t0 = Date.now();
    const outs = await handle(Array.from({ length: 30 }, () => ({ name: 'update_counter', args: { name: 'Pushups', delta: 1 } })));
    const ms = Date.now() - t0;
    assert.equal(writes, 1, '30 spoken counts in one message → ONE write');
    assert.ok(ms < 2000, `the answer comes back at once (${ms} ms), no waiting timer`);
    assert.equal(outs.length, 30);
    assert.ok(outs.every(o => o === outs[0]), 'every call hears the same answer (the new total)');
    assert.equal(storageManager.getState().counters.find((c: any) => c.id === 'c-sum').todayCount, 30);
    writes = 0;
    await handle([{ name: 'update_counter', args: { name: 'Pull-up sets', delta: 8 } }, { name: 'read_quotes', args: {} }, { name: 'update_counter', args: { name: 'Pull-up sets', delta: 10 } },
        { name: 'update_counter', args: { name: 'Pushups', delta: 1, why: 'set 1' } }, { name: 'update_counter', args: { name: 'Pushups', delta: 1, why: 'set 2' } }]);
    assert.equal(writes, 4, 'a best counter keeps a set of 8 and a set of 10 as two entries; different notes stay apart');
    assert.equal(storageManager.getState().counters.find((c: any) => c.id === 'c-best').todayCount, 10, 'best of 8 and 10 = 10, never 18');
    ok('R1 count-along: 30 counts in one message → one write, answered at once; best/latest and different notes never merged');
}
{ // R2: the journal stays private in Public Mode (tools and the vault journal folder)
    const pub = createToolRunner({ executeTool: executeAppTool, publicMode: true, settings, notify: false });
    assert.match((await pub('read_journal', {})).label, /Public Mode/);
    assert.match((await pub('add_journal_entry', { text: 'secret' })).label, /Public Mode/);
    const gist = await pub('read_daily_gist', {});
    assert.ok(gist.ok && !gist.content.includes('"journal"'), 'the Daily Gist comes without its journal part');
    const host = (globalThis as any).window.__WHATCHADOIN_HOST__;
    host.vault = { read: async ({ path }: any) => ({ path, text: 'journal text' }), search: async () => [{ path: 'Journal/Dec.md', name: 'Dec' }, { path: 'wiki/a.md', name: 'a' }],
        list: async () => ({ folders: ['Journal', 'wiki'], notes: [] }), backlinks: async () => ['journal/Dec.md', 'wiki/b.md'] };
    host.memos = { config: async () => ({ journalFolder: 'Journal' }) };
    assert.match((await pub('vault_read', { path: 'journal/Dec.md' })).label, /journal is private/);
    assert.ok(!(await pub('vault_search', { query: 'x' })).content.includes('Journal/Dec.md'));
    assert.ok(!(await pub('vault_list', { folder: '' })).content.includes('"Journal"'));
    assert.ok(!(await pub('vault_backlinks', { path: 'wiki/a.md' })).content.includes('journal/Dec.md'));
    const priv = createToolRunner({ executeTool: executeAppTool, publicMode: false, settings, notify: false });
    assert.ok((await priv('vault_read', { path: 'Journal/Dec.md' })).content.includes('journal text'), 'outside Public Mode the journal reads as before');
    delete host.vault; delete host.memos;
    ok('R2 Public Mode: journal tools refused, the Gist without its journal, vault tools never reach the journal folder');
}
{ // R3: a failed live start leaves nothing open (OpenAI and Gemini)
    const g = globalThis as any;
    const saved = { nav: g.navigator, fetch: g.fetch, RTC: g.RTCPeerConnection, WS: g.WebSocket, Audio: g.Audio, AC: g.window.AudioContext };
    const stopped: string[] = [];
    const stream = { getTracks: () => [{ stop: () => stopped.push('track') }], getAudioTracks: () => [{ enabled: true }] };
    Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia: async () => stream } }, configurable: true });
    class FakeCtx { state = 'running'; sampleRate = 48000; currentTime = 0; destination = {}; resume = async () => {}; close = async () => { stopped.push('ctx'); };
        createAnalyser() { return { fftSize: 0, getFloatTimeDomainData() {} }; } createMediaStreamSource() { return { connect() {} }; } }
    g.window.AudioContext = FakeCtx;
    g.Audio = class { autoplay = false; srcObject: unknown = null; };
    g.fetch = async () => new Response(JSON.stringify({ value: 'ek_test' }), { status: 200 });
    g.RTCPeerConnection = class { createDataChannel() { return { close: () => stopped.push('dc'), readyState: 'connecting' }; } addTrack() {} close() { stopped.push('pc'); } async createOffer() { throw new Error('offer failed'); } };
    const { startOpenAIRealtime } = await import('../src/features/talk/openaiRealtime.ts');
    const events = { onTranscript() {}, onUserTurnStart() {}, onToolCalls: async () => [], onLevel() {}, onStatus() {}, onError() {} };
    await assert.rejects(startOpenAIRealtime({ apiKey: 'k', model: 'm', instructions: '', tools: [], events, audioContext: new FakeCtx() as any }), /offer failed/);
    assert.deepEqual(stopped.sort(), ['ctx', 'dc', 'pc', 'track'], 'OpenAI: mic, channel, connection and audio context closed');
    stopped.length = 0;
    g.WebSocket = class { constructor() { throw new Error('socket refused'); } };
    const { startGeminiLive } = await import('../src/features/talk/geminiLive.ts');
    await assert.rejects(startGeminiLive({ apiKey: 'k', model: 'm', instructions: '', tools: [], events, audioContext: new FakeCtx() as any }), /socket refused/);
    assert.deepEqual(stopped.sort(), ['ctx', 'track'], 'Gemini: mic and audio context closed');
    Object.defineProperty(globalThis, 'navigator', { value: saved.nav, configurable: true });
    Object.assign(g, { fetch: saved.fetch, RTCPeerConnection: saved.RTC, WebSocket: saved.WS, Audio: saved.Audio }); g.window.AudioContext = saved.AC;
    ok('R3 a failed Talk start (OpenAI SDP, Gemini socket) closes the mic, the connection and the audio context');
}
{ // R9: OpenAI: parallel function calls → one response.create, after response.done and every output
    const g = globalThis as any;
    const saved = { nav: g.navigator, fetch: g.fetch, RTC: g.RTCPeerConnection, Audio: g.Audio };
    const sent: any[] = [];
    let dc: any;
    Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }], getAudioTracks: () => [{ enabled: true }] }) } }, configurable: true });
    class FakeCtx { resume = async () => {}; close = async () => {}; createAnalyser() { return { fftSize: 0, getFloatTimeDomainData() {} }; } createMediaStreamSource() { return { connect() {} }; } }
    g.Audio = class { autoplay = false; srcObject: unknown = null; };
    let n = 0;
    g.fetch = async () => (n++ === 0 ? new Response(JSON.stringify({ value: 'ek' })) : new Response('v=0 answer', { status: 201 }));
    g.RTCPeerConnection = class { createDataChannel() { dc = { readyState: 'open', send: (m: string) => sent.push(JSON.parse(m)), close() {} }; return dc; } addTrack() {} close() {}
        async createOffer() { return { sdp: 'offer' }; } async setLocalDescription() {} async setRemoteDescription() {} };
    const { startOpenAIRealtime } = await import('../src/features/talk/openaiRealtime.ts');
    const order: string[] = [];
    const events = { onTranscript() {}, onUserTurnStart() {}, onLevel() {}, onStatus() {}, onError() {},
        onToolCalls: async (c: any[]) => { order.push(c.map(x => x.name).join('+')); await new Promise(r => setTimeout(r, 15)); return c.map(x => `out ${x.name}`); } };
    const sess = await startOpenAIRealtime({ apiKey: 'k', model: 'm', instructions: '', tools: [], events, audioContext: new FakeCtx() as any });
    const msg = (m: unknown) => dc.onmessage({ data: JSON.stringify(m) });
    msg({ type: 'response.function_call_arguments.done', call_id: 'a', name: 'tool_a', arguments: '{}' });
    msg({ type: 'response.function_call_arguments.done', call_id: 'b', name: 'tool_b', arguments: '{}' });
    msg({ type: 'response.done' });
    await new Promise(r => setTimeout(r, 80));
    assert.deepEqual(sent.filter(m => m.type !== 'session.update').map(m => m.type === 'conversation.item.create' ? m.item.call_id : m.type), ['a', 'b', 'response.create'], 'both outputs, then ONE response.create');
    assert.deepEqual(order, ['tool_a+tool_b'], 'the calls of one response are handed over together (so count-along can merge them)');
    await sess.stop();
    Object.defineProperty(globalThis, 'navigator', { value: saved.nav, configurable: true });
    Object.assign(g, { fetch: saved.fetch, RTCPeerConnection: saved.RTC, Audio: saved.Audio });
    ok('R9 OpenAI: a response\'s function calls run together after response.done, outputs sent, then one response.create');
}
{ // R4 + re-review 6: rescan pages every changed note, asks before a costly scan, keeps a cursor, survives a model error
    const { rescanGoals } = await import('../src/features/ai/goalRescan.ts');
    const prof = { id: 'x', name: 'x', provider: 'openai', model: 'm', apiKey: 'k' };
    const reset = () => storageManager.updateState((s: any) => ({ ...s, settings: { ...s.settings, goalRescan: { doNotReAdd: [], added: [] } } }));
    const pageOf = (all: any[]) => async (since: number, _h: boolean, limit: number, after?: { mtime: number; key: string }) =>
        all.filter(n => n.mtime >= since && (!after || n.mtime > after.mtime || (n.mtime === after.mtime && n.key > after.key))).slice(0, limit);
    const countOf = (all: any[]) => async (since: number, h: boolean, after?: any) => (await pageOf(all)(since, h, 1e9, after)).length;
    const pathsIn = (p: string) => [...p.matchAll(/<note path="([^"]+)"/g)].map(m => m[1]!);
    reset();
    const all = Array.from({ length: 95 }, (_, i) => { const k = `n${String(i).padStart(3, '0')}.md`; return { path: k, text: `note ${i}`, mtime: 1000 + Math.floor(i / 3), key: k }; });
    // asked first: 95 notes = 3 model calls
    let asked: number[] = [], calls = 0;
    const no = await rescanGoals({ profile: prof, settings, publicMode: false, notify: false, notes: pageOf(all), count: countOf(all), confirmLarge: async (n, p) => { asked = [n, p]; return false; }, ask: async () => { calls++; return '[]'; } });
    assert.deepEqual(asked, [95, 3]);
    assert.equal(calls, 0, 'declined: no model call');
    assert.match(no.message, /95 notes changed: reading them takes 3 model calls \(about 180k tokens on your key\)\. Not started\./);
    assert.equal(storageManager.getState().settings.goalRescan!.lastRescanAt, undefined, 'declined: nothing saved');
    const seen: string[] = [];
    let firstPageAt = '';
    const page = async (...a: Parameters<ReturnType<typeof pageOf>>) => { if (!firstPageAt) firstPageAt = new Date().toISOString(); return pageOf(all)(...a); };
    const r = await rescanGoals({ profile: prof, settings, publicMode: false, notify: false, notes: page, count: countOf(all), confirmLarge: async () => true,
        ask: async (p: string) => { seen.push(...pathsIn(p)); await new Promise(x => setTimeout(x, 5)); return '[]'; } });
    assert.equal(new Set(seen).size, 95, 'every changed note is read (40 + 40 + 15), none skipped at page edges with equal mtimes');
    assert.match(r.message, /Read 95 notes/);
    assert.ok(storageManager.getState().settings.goalRescan!.lastRescanAt! <= firstPageAt, 'the cutoff is the moment before reading');
    assert.equal(storageManager.getState().settings.goalRescan!.cursor, undefined, 'finished: no cursor left');
    // a single page runs without asking
    reset();
    let confirmAsked = false;
    await rescanGoals({ profile: prof, settings, publicMode: false, notify: false, notes: pageOf(all.slice(0, 12)), count: countOf(all.slice(0, 12)), confirmLarge: async () => { confirmAsked = true; return false; }, ask: async () => '[]' });
    assert.equal(confirmAsked, false, 'one page: no question');
    // a model error on page 2 keeps page 1's goals, with Undo and a saved cursor; the next rescan goes on from there
    reset();
    let n = 0;
    const r2 = await rescanGoals({ profile: prof, settings, publicMode: false, notify: false, notes: pageOf(all), count: countOf(all), confirmLarge: async () => true,
        ask: async () => { if (++n === 2) throw new Error('API error (503): busy'); return JSON.stringify([{ name: 'Goal from page one', type: 'life' }]); } });
    assert.deepEqual(r2.added, ['Goal from page one']);
    assert.ok(r2.undo, 'what was added keeps its Undo');
    assert.match(r2.message, /stopped: API error \(503\): busy\. Rescan again to go on/);
    const gr = storageManager.getState().settings.goalRescan!;
    assert.deepEqual(gr.cursor, { mtime: all[39]!.mtime, key: all[39]!.key }, 'the cursor sits after the last page that worked');
    assert.deepEqual(gr.added.map(a => a.name), ['Goal from page one']);
    const resumed: string[] = [];
    await rescanGoals({ profile: prof, settings, publicMode: false, notify: false, notes: pageOf(all), count: countOf(all), confirmLarge: async () => true, ask: async (p: string) => { resumed.push(...pathsIn(p)); return '[]'; } });
    assert.equal(resumed[0], all[40]!.path, 'resumes right after the cursor');
    assert.equal(resumed.length, 55);
    r2.undo!();
    // 450 notes with ONE mtime: cut at 400 with a cursor, the next rescan reads the last 50 (no loop)
    reset();
    const same = Array.from({ length: 450 }, (_, i) => { const k = `s${String(i).padStart(3, '0')}`; return { path: k, text: '', mtime: 7000, key: k }; });
    const r3 = await rescanGoals({ profile: prof, settings, publicMode: false, notify: false, notes: pageOf(same), count: countOf(same), confirmLarge: async () => true, ask: async () => '[]' });
    assert.match(r3.message, /rescan again/);
    assert.deepEqual(storageManager.getState().settings.goalRescan!.cursor, { mtime: 7000, key: 's399' });
    const rest: string[] = [];
    await rescanGoals({ profile: prof, settings, publicMode: false, notify: false, notes: pageOf(same), count: countOf(same), confirmLarge: async () => true, ask: async (p: string) => { rest.push(...pathsIn(p)); return '[]'; } });
    assert.deepEqual([rest.length, rest[0]], [50, 's400'], 'the next rescan reads the 50 left, not the same 400 again');
    // web path (JSON memos): oldest first, every page, the real changedNotes + countChanged
    storageManager.updateState((s: any) => ({ ...s, settings: { ...s.settings, goalRescan: { doNotReAdd: [], added: [] } },
        plans: { ...s.plans, byRoutine: {}, lifePlans: Array.from({ length: 45 }, (_, i) => ({ id: `w${String(44 - i).padStart(2, '0')}`, name: `Memo ${44 - i}`, content: 'x', isLife: true, updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 44 - i)).toISOString() })) } }));
    const webSeen: string[] = [];
    let webAsked: number[] = [];
    await rescanGoals({ profile: prof, settings, publicMode: false, notify: false, confirmLarge: async (a, b) => { webAsked = [a, b]; return true; }, ask: async (p: string) => { webSeen.push(...pathsIn(p)); return '[]'; } });
    assert.deepEqual(webAsked, [45, 2]);
    assert.equal(webSeen.length, 45);
    assert.equal(webSeen[0], 'Memo 0', 'oldest first (the list in the file was newest first)');
    // the tool path: without confirm the model is told to ask; with confirm: true it runs
    reset();
    const { rescanGoals: rg } = await import('../src/features/ai/goalRescan.ts');
    const run = createToolRunner({ executeTool: executeAppTool, publicMode: false, settings, notify: false,
        rescanGoals: ({ confirm }) => rg({ profile: prof, settings, publicMode: false, notify: false, notes: pageOf(all), count: countOf(all), confirmLarge: async () => confirm, ask: async () => '[]' }) });
    assert.match((await run('rescan_goals', {})).content, /Not started\. Tell the user the cost; if they say yes, call rescan_goals again with confirm: true\./);
    assert.match((await run('rescan_goals', { confirm: true })).content, /Read 95 notes/);
    ok('R4/6 rescan: asks before a multi-call scan, pages everything (vault and web), cutoff before reading, a model error keeps what was added (Undo + cursor), a cut backlog resumes even with one shared mtime');
}
{ // R6 + R7: Public Mode refuses whole-collection writes and the rescan; read_state hides the rescan names
    storageManager.updateState((s: any) => ({ ...s, tasks: { quick: [{ id: 'd-pub', name: 'Done public', completed: true, isPublic: true }, { id: 'd-priv', name: 'Done private', completed: true }] },
        settings: { ...s.settings, goalRescan: { doNotReAdd: ['secret goal'], added: [{ id: 'g', name: 'Secret goal' }] } } }));
    let rescans = 0;
    const pub = createToolRunner({ executeTool: executeAppTool, publicMode: true, settings, notify: false, rescanGoals: async () => { rescans++; return { message: 'x' }; } });
    const c = await pub('clear_completed_tasks', {});
    assert.equal(c.ok, false);
    assert.ok(storageManager.getState().tasks.quick.some((t: any) => t.id === 'd-priv'), 'a private finished task is not deleted');
    assert.equal((await pub('rescan_goals', {})).ok, false);
    assert.equal(rescans, 0);
    assert.ok(!(await pub('read_state', {})).content.includes('ecret goal'), 'read_state in Public Mode carries no rescan names');
    ok('R6/R7 Public Mode: clear_* refused (private items safe), rescan refused, rescan names hidden');
}
{ // R8: read-only folders ignore case and Unicode form
    const { NoteWriteEngine, inReadOnly } = await import('../obsidian-plugin/agentVault.ts');
    assert.ok(inReadOnly('Raw/Source.md', ['raw']) && inReadOnly('raw/a.md', ['RAW ']) && inReadOnly('café/x.md', ['café']));
    assert.ok(!inReadOnly('rawish/x.md', ['raw']));
    const files = new Map([['RAW/x.md', 'keep']]);
    const io = { exists: (p: string) => files.has(p), read: async (p: string) => files.get(p)!, write: async (p: string, t: string) => { files.set(p, t); }, trash: async () => {}, rename: async () => {}, unlinkMemo: async () => {}, now: () => new Date(), newId: () => 'id' };
    const eng = new NoteWriteEngine(io, () => ({ mode: 'direct', aiFolder: 'whatchadoin_ai', readOnlyFolders: ['raw'] }));
    assert.equal((await eng.write({ path: 'RAW/x.md', text: 'changed', why: 'x' })).status, 'refused');
    assert.equal(files.get('RAW/x.md'), 'keep');
    const main = fs.readFileSync(new URL('../obsidian-plugin/main.ts', import.meta.url), 'utf8');
    assert.ok(main.includes('No folder named:'), 'the settings tab warns about an entry that names no folder');
    ok('R8 read-only folders: "Raw", "RAW" and decomposed accents are caught; settings warn about unknown entries');
}
{ // R10: a yes counts only from a turn after the question; the request itself and "delete it" never do; the on-screen buttons
    const { createYesGate } = await import('../src/features/talk/yesGate.ts');
    let shown: string | null = null;
    const gate = createYesGate(q => { shown = q; }, 20);
    gate.userTurnBegan();
    assert.ok(await gate.check('delete_quick_task', { name: 'Milk' }));
    assert.equal(shown, 'Delete "Milk"?', 'the question shows on screen');
    gate.heard('can you delete it, go ahead'); // late transcript of the request (same turn)
    assert.ok(await gate.check('delete_quick_task', { name: 'Milk', confirm: true }), 'the request itself is not a yes');
    gate.userTurnBegan(); gate.heard('delete it');
    assert.ok(await gate.check('delete_quick_task', { name: 'Milk', confirm: true }), '"delete it" is not a yes');
    gate.answer(true);
    assert.equal(await gate.check('delete_quick_task', { name: 'Milk', confirm: true }), null, 'the on-screen Yes lets it through');
    const g2 = createYesGate(q => { shown = q; }, 20);
    await g2.check('clear_completed_tasks', {});
    assert.ok(await g2.check('clear_completed_tasks', { confirm: true }), 'without any transcript, confirm: true alone never passes');
    g2.answer(false);
    assert.equal(shown, null, 'No closes the question');
    const tv = fs.readFileSync(new URL('../src/features/talk/TalkView.tsx', import.meta.url), 'utf8');
    assert.ok(tv.includes('wai-talk-yes') && tv.includes("sendText(yes ? 'Yes, go ahead.'"), 'Yes/No buttons tell the model');
    ok('R10 spoken yes: only from a later user turn or the on-screen Yes; never the request, "delete it" or confirm alone');
}
{ // R11: Undo holds only the tool's own change, even when another change lands while the call is awaited
    const exec = async (n: string, a: Record<string, unknown>) => {
        const p = executeAppTool(n, a); // the shared tool writes synchronously in here
        await new Promise(r => setTimeout(r, 5));
        storageManager.updateState((s: any) => ({ ...s, tasks: { quick: [...s.tasks.quick, { id: 'outside', name: 'From the MCP' }] } }));
        return p;
    };
    const run = createToolRunner({ executeTool: exec, publicMode: false, settings, notify: false });
    const r = await run('add_quick_task', { name: 'Mine' });
    r.undo!();
    const names = storageManager.getState().tasks.quick.map((t: any) => t.name);
    assert.ok(!names.includes('Mine') && names.includes('From the MCP'), 'Undo removes only what the tool did');
    ok('R11 Undo is computed from the tool\'s own write (Talk\'s handler runs calls one at a time: R1)');
}
{ // R5 (behavioural): every Talk audio context is made in a tap and closed exactly once
    const { AttemptContexts } = await import('../src/features/talk/talkSession.ts');
    const made: any[] = [];
    const mk = () => { const c = { closes: 0, close: async () => { c.closes++; } }; made.push(c); return c as any; };
    const ctxs = new AttemptContexts(mk());          // the Talk tap
    const a1 = ctxs.take();                          // attempt 1 (fails: no key)
    a1.close(); a1.close();                          // the problem path and the effect cleanup both close it
    ctxs.fromTap(mk());                              // "Try again" tap
    const a2 = ctxs.take();
    assert.ok(a2.ctx && a2.ctx !== a1.ctx, 'the retry gets the context its own tap made');
    ctxs.fromTap(mk());                              // another tap before that attempt ended…
    ctxs.fromTap(mk());                              // …and another: the one waiting is replaced and closed
    a2.close();
    ctxs.dispose();                                  // Talk closed with one still waiting
    assert.deepEqual(made.map(c => c.closes), [1, 1, 1, 1], 'each context closed once, none left open');
    ok('R5 Talk audio contexts (AttemptContexts, used by TalkView): made per tap, closed exactly once on every path');
}
{ // re-review 2: Public Mode keeps the journal out of the REAL plugin vault ops, whatever the path spelling
    const { loadPlugin } = await import('./_fake-vault.ts');
    const { plugin } = await loadPlugin({
        'whatchadoin_journal/Journal — December 2026.md': { text: 'journal secret', mtime: 50 },
        'wiki/a.md': { text: 'hello journal secret', mtime: 60 },
        'wiki/Diary.md': { text: 'private memo text', mtime: 70, memo: ['life'] },
    }, { journalFolder: 'whatchadoin_journal' }); // a non-default folder (an install from before D146 keeps this one)
    const J = 'Journal — December 2026.md';
    for (const path of [`/whatchadoin_journal/${J}`, `whatchadoin_journal\\${J}`, `WHATCHADOIN_JOURNAL/${J}`, `whatchadoin_journal//${J}`]) {
        await assert.rejects(plugin.vaultRead({ path, hideJournal: true }), /journal is private/, `read ${path}`);
        assert.throws(() => plugin.vaultBacklinks({ path, hideJournal: true }), /journal is private/);
    }
    for (const folder of ['/whatchadoin_journal', 'whatchadoin_journal\\', 'Whatchadoin_Journal']) assert.throws(() => plugin.vaultList({ folder, hideJournal: true }), /journal is private/, `list ${folder}`);
    assert.deepEqual(plugin.vaultList({ folder: '', hideJournal: true }).folders, ['wiki'], 'the root list drops the journal folder');
    assert.deepEqual((await plugin.vaultSearch({ query: 'journal', hideJournal: true })).map((h: any) => h.path), ['wiki/a.md']);
    assert.deepEqual((await plugin.vaultChanged({ since: 0, hideJournal: true })).map((n: any) => n.path), ['wiki/a.md', 'wiki/Diary.md']);
    assert.equal(plugin.vaultChangedCount({ since: 0, hideJournal: true }), 2);
    assert.equal((await plugin.vaultRead({ path: `whatchadoin_journal/${J}` })).text, 'journal secret', 'outside Public Mode it reads as before');
    // the private-memo switch on the same real ops
    await assert.rejects(plugin.vaultRead({ path: 'wiki/Diary.md', hidePrivate: true }), /private memo; access is off/);
    plugin.settings.agentsReadPrivateMemos = false;
    await assert.rejects(plugin.vaultRead({ path: 'wiki/Diary.md' }), /private memo/, 'the plugin setting closes it even if the app does not ask');
    assert.equal(plugin.vaultChangedCount({ since: 0 }), 1, 'and it is not counted for a rescan (nor the journal: private for the switch too, D148)');
    await assert.rejects(plugin.vaultRead({ path: `whatchadoin_journal/${J}` }), /private/, 'switch off: the journal folder (no memo frontmatter) is closed like a private memo (D148)');
    // the app side runs the same normalised check (second line of defence)
    const { inJournal } = await import('../src/utils/vaultPath.ts');
    assert.ok(inJournal('/Journal\\x.md', 'journal') && !inJournal('journalish/x.md', 'journal'));
    ok('re-review 2: the real plugin ops hide the journal in Public Mode ("/…", "\\\\", any case), and private memos per the switch');
}
{ // re-review 3: a re-ask keeps the question's turn; a yes still being transcribed is waited for
    const { createYesGate } = await import('../src/features/talk/yesGate.ts');
    const gate = createYesGate(() => {}, 200);
    gate.userTurnBegan();                                             // "delete Walk"
    assert.ok(await gate.check('delete_habit', { name: 'Walk' }));    // asks
    gate.userTurnBegan();                                             // OpenAI: speech_started for the answer…
    setTimeout(() => gate.heard('yes'), 30);                          // …its transcript arrives a moment later
    const t0 = Date.now();
    assert.equal(await gate.check('delete_habit', { name: 'Walk', confirm: true }), null, 'the model called again before the words arrived: waited, then yes');
    assert.ok(Date.now() - t0 < 200);
    const g2 = createYesGate(() => {}, 20);
    g2.userTurnBegan();
    await g2.check('delete_habit', { name: 'Run' });
    g2.userTurnBegan(); g2.heard('hmm');                              // not a yes
    assert.ok(await g2.check('delete_habit', { name: 'Run' }));       // re-ask: must keep the ORIGINAL turn
    g2.heard('yes, delete');                                          // the same answering turn now says yes
    assert.equal(await g2.check('delete_habit', { name: 'Run' }), null, 'a yes in the turn after the first question still counts after a re-ask');
    ok('re-review 3: re-asking keeps the turn of the first question; check waits briefly for a transcript under way');
}
{ // re-review 4 + 5: the REAL adapters: Gemini turn starts, OpenAI response.create never during an active response
    const g = globalThis as any;
    const saved = { nav: g.navigator, WS: g.WebSocket, AC: g.window.AudioContext, fetch: g.fetch, RTC: g.RTCPeerConnection, Audio: g.Audio };
    Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }], getAudioTracks: () => [{ enabled: true }] }) } }, configurable: true });
    class FakeCtx { state = 'running'; sampleRate = 48000; currentTime = 0; destination = {}; resume = async () => {}; close = async () => {};
        createMediaStreamSource() { return { connect: (n: any) => n, disconnect() {} }; } createScriptProcessor() { return { connect: (n: any) => n, disconnect() {}, onaudioprocess: null }; }
        createGain() { return { gain: { value: 1 }, connect: (n: any) => n }; } createBuffer() { return { getChannelData: () => new Float32Array(1), duration: 0 }; }
        createBufferSource() { return { connect() {}, start() {}, stop() {}, onended: null }; } createAnalyser() { return { fftSize: 0, getFloatTimeDomainData() {} }; } }
    g.window.AudioContext = FakeCtx;
    let ws: any;
    g.WebSocket = class { static OPEN = 1; static CONNECTING = 0; readyState = 1; sent: any[] = []; onopen: any; onmessage: any; onclose: any; onerror: any;
        constructor() { ws = this; } send(m: string) { this.sent.push(JSON.parse(m)); } close() {} };
    const { startGeminiLive } = await import('../src/features/talk/geminiLive.ts');
    const { createYesGate } = await import('../src/features/talk/yesGate.ts');
    const gate = createYesGate(() => {}, 20);
    let allowed: (string | null)[] = [];
    const events = { onLevel() {}, onStatus() {}, onError() {},
        onUserTurnStart: () => gate.userTurnBegan(),
        onTranscript: (role: string, text: string, final: boolean) => { if (role === 'user' && final) gate.heard(text); },
        onToolCalls: async (calls: any[]) => { for (const c of calls) allowed.push(await gate.check(c.name, c.args)); return calls.map(() => 'ok'); } };
    await startGeminiLive({ apiKey: 'k', model: 'm', instructions: '', tools: [], events, audioContext: new FakeCtx() as any });
    const msg = async (m: unknown) => { await ws.onmessage({ data: JSON.stringify(m) }); };
    await msg({ setupComplete: {} });
    await msg({ serverContent: { inputTranscription: { text: 'please delete walk' } } });
    await msg({ toolCall: { functionCalls: [{ id: '1', name: 'delete_habit', args: { name: 'Walk' } }] } });
    await msg({ serverContent: { inputTranscription: { text: ' and go ahead' } } });          // a late piece of the request
    await msg({ serverContent: { outputTranscription: { text: 'Delete Walk?' } } });
    await msg({ toolCall: { functionCalls: [{ id: '2', name: 'delete_habit', args: { name: 'Walk', confirm: true } }] } });
    assert.ok(allowed[0] && allowed[1], 'the late "go ahead" from the request is not a yes');
    await msg({ serverContent: { turnComplete: true } });
    await msg({ serverContent: { inputTranscription: { text: 'yes' } } });                     // the real answer, after the model finished
    await msg({ serverContent: { outputTranscription: { text: 'Deleting.' } } });
    await msg({ toolCall: { functionCalls: [{ id: '3', name: 'delete_habit', args: { name: 'Walk', confirm: true } }] } });
    assert.equal(allowed[2], null, 'a yes after the model finished its question counts');
    // OpenAI: sendText (the on-screen Yes) while a response is active waits for response.done
    const sent: any[] = [];
    let dc: any;
    g.Audio = class { autoplay = false; srcObject: unknown = null; };
    let n = 0;
    g.fetch = async () => (n++ === 0 ? new Response(JSON.stringify({ value: 'ek' })) : new Response('v=0', { status: 201 }));
    g.RTCPeerConnection = class { createDataChannel() { dc = { readyState: 'open', send: (m: string) => sent.push(JSON.parse(m)), close() {} }; return dc; } addTrack() {} close() {}
        async createOffer() { return { sdp: 'o' }; } async setLocalDescription() {} async setRemoteDescription() {} };
    const { startOpenAIRealtime } = await import('../src/features/talk/openaiRealtime.ts');
    const oe = { onTranscript() {}, onUserTurnStart() {}, onLevel() {}, onStatus() {}, onError() {}, onToolCalls: async (c: any[]) => c.map(() => 'ok') };
    const sess = await startOpenAIRealtime({ apiKey: 'k', model: 'm', instructions: '', tools: [], events: oe, audioContext: new FakeCtx() as any });
    const dm = (m: unknown) => dc.onmessage({ data: JSON.stringify(m) });
    dm({ type: 'response.created' });
    sess.sendText('Yes, go ahead.');
    assert.deepEqual(sent.filter(m => m.type === 'response.create').length, 0, 'no response.create while a response is active');
    dm({ type: 'response.done' });
    await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(sent.filter(m => m.type !== 'session.update').map(m => m.type), ['conversation.item.create', 'response.create'], 'sent once the response is done');
    sess.sendText('No.');                                                                      // idle now: right away…
    assert.equal(sent.filter(m => m.type === 'response.create').length, 1, '…but not twice while the first is still starting');
    dm({ type: 'response.created' }); dm({ type: 'response.done' });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(sent.filter(m => m.type === 'response.create').length, 2);
    await sess.stop();
    Object.defineProperty(globalThis, 'navigator', { value: saved.nav, configurable: true });
    Object.assign(g, { WebSocket: saved.WS, fetch: saved.fetch, RTCPeerConnection: saved.RTC, Audio: saved.Audio }); g.window.AudioContext = saved.AC;
    ok('re-review 4/5: Gemini opens a user turn only after the model finished (late request words are no yes); OpenAI defers response.create past an active response');
}
{ // re-review 7: Public Mode switched mid-Talk: the runner reads it at every call; switching it ON ends the talk
    const { publicModeChange } = await import('../src/features/talk/talkSession.ts');
    storageManager.updateState((s: any) => ({ ...s, tasks: { quick: [{ id: 'p1', name: 'Public one', isPublic: true }, { id: 'p2', name: 'Private one' }] } }));
    let pub = true;
    const run = createToolRunner({ executeTool: executeAppTool, publicMode: () => pub, settings, notify: false });
    assert.ok(!(await run('read_quick_tasks', {})).content.includes('Private one'));
    pub = false;
    assert.ok((await run('read_quick_tasks', {})).content.includes('Private one'), 'switched off: the same runner sees everything at once');
    assert.equal(publicModeChange(false, true), 'end', 'switched ON mid-talk (the model knows private items): end with a plain line');
    assert.equal(publicModeChange(true, false), 'keep');
    assert.equal(publicModeChange(null, true), 'keep', 'no live session: nothing to end');
    ok('re-review 7: Public Mode read live by the runner; turned on mid-talk ends the talk instead of a silent restart');
}


{ // final review 1: Public Mode switched on WHILE Talk was connecting ends it as soon as it goes live
    const { endTalkIfPublicNow, PUBLIC_MODE_ENDED } = await import('../src/features/talk/talkSession.ts');
    let stopped = 0, line = '';
    const sess = { stop: async () => { stopped++; } };
    // the order TalkView runs after start() resolves: session set, startedPublic = Public Mode at start (off), then the check
    assert.equal(endTalkIfPublicNow(sess, false, true, l => { line = l; }), true, 'switched on during connecting: ended right after going live');
    assert.deepEqual([stopped, line], [1, PUBLIC_MODE_ENDED]);
    assert.equal(endTalkIfPublicNow(sess, false, false, () => {}), false, 'still off: keeps going');
    assert.equal(endTalkIfPublicNow(sess, true, true, () => {}), false, 'started public: keeps going');
    assert.equal(endTalkIfPublicNow(null, null, true, () => {}), false, 'not live yet (null): nothing to end, the check after start catches it');
    const tv = fs.readFileSync(new URL('../src/features/talk/TalkView.tsx', import.meta.url), 'utf8');
    assert.ok(/startedPublic\.current = publicAtStart;\s*\/\/[^\n]*\n\s*endPublicTalk\(\);/.test(tv), 'TalkView runs the check right after the session goes live');
    ok('final 1: Public Mode turned on while Talk connects ends the talk the moment it goes live');
}
{ // final review 2: confirm on rescan_goals counts only after the cost was told; in Talk it also needs the user's yes
    const prof = { id: 'x', name: 'x', provider: 'openai', model: 'm', apiKey: 'k' };
    const { rescanGoals } = await import('../src/features/ai/goalRescan.ts');
    const all = Array.from({ length: 95 }, (_, i) => ({ path: `q${i}`, text: '', mtime: 9000 + i, key: `q${String(i).padStart(3, '0')}` }));
    const page = async (since: number, _h: boolean, limit: number, after?: any) => all.filter(n => n.mtime >= since && (!after || n.mtime > after.mtime)).slice(0, limit);
    const count = async (since: number, h: boolean, after?: any) => (await page(since, h, 1e9, after)).length;
    let calls = 0;
    const reset = () => storageManager.updateState((s: any) => ({ ...s, settings: { ...s.settings, goalRescan: { doNotReAdd: [], added: [] } } }));
    const scan = ({ confirm }: { confirm: boolean }) => rescanGoals({ profile: prof, settings, publicMode: false, notify: false, notes: page, count, confirmLarge: async () => confirm, ask: async () => { calls++; return '[]'; } });
    // chat: a first call with confirm: true is NOT a yes (the cost was never shown)
    reset();
    const chat = createToolRunner({ executeTool: executeAppTool, publicMode: false, settings, notify: false, rescanGoals: scan });
    assert.match((await chat('rescan_goals', { confirm: true })).content, /Not started\./);
    assert.equal(calls, 0, 'no model call on an unearned confirm');
    assert.match((await chat('rescan_goals', { confirm: true })).content, /Read 95 notes/, 'after the cost was told in this turn, confirm counts');
    assert.equal(calls, 3);
    const nextTurn = createToolRunner({ executeTool: executeAppTool, publicMode: false, settings, notify: false, rescanGoals: scan });
    reset(); calls = 0;
    assert.match((await nextTurn('rescan_goals', { confirm: true })).content, /Not started\./, 'a new turn (new runner) must tell the cost again');
    // Talk: after the cost, confirm still needs the user's own yes (the gate)
    const { createYesGate } = await import('../src/features/talk/yesGate.ts');
    let shown: string | null = null;
    const gate = createYesGate(q => { shown = q; }, 20);
    reset(); calls = 0;
    const talk = createToolRunner({ executeTool: executeAppTool, publicMode: false, settings, notify: false, rescanGoals: scan, needsYes: gate.check });
    gate.userTurnBegan();
    assert.match((await talk('rescan_goals', {})).content, /Not started\./);
    const w = await talk('rescan_goals', { confirm: true });
    assert.match(w.content, /ask the user "Run the long rescan of your notes\?"/);
    assert.equal(shown, 'Run the long rescan of your notes?', 'the question is on screen with Yes / No');
    assert.equal(calls, 0, 'confirm alone does not start it in Talk');
    gate.userTurnBegan(); gate.heard('yes go ahead');
    assert.match((await talk('rescan_goals', { confirm: true })).content, /Read 95 notes/, 'a spoken yes in a later turn starts it');
    ok('final 2: rescan confirm counts only after the cost was told in that turn; in Talk it also needs the user\'s yes');
}

console.log(`\nverify-whatchadoin-ai: ${passedCount()} checks passed`);
process.exit(0);

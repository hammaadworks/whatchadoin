// Schema checks: the three loaders (app storage, Gist sync, MCP) turn old and current files into a whole state, and
// a current file loses nothing. Fixtures only: the real planner file is never read. Run: pnpm test:sync
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeBrowser, ok, passedCount } from './_harness.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
assert.ok(!fs.existsSync(path.join(root, 'routine.json')), 'stale root routine.json must not exist (data/routine.json is the one file)');
assert.ok(!fs.existsSync(path.join(root, 'vite.config.js')) && fs.existsSync(path.join(root, 'vite.config.ts')), 'one vite config (.ts)');
ok('repo hygiene: one data file location, one vite config');

fakeBrowser({ host: { read: async () => null, write: async () => {} } });
process.env.WHATCHADOIN_STATE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wcd-schema-')), 'routine.json');
process.env.WHATCHADOIN_SYNC = 'off';
const { stateProblem } = await import('../src/utils/stateShape.ts');
const { createDefaultState } = await import('../src/types/schema.ts');
const { storageManager } = await import('../src/services/storageManager.ts');
const { normalizeRemotePayload, granularUnionMerge } = await import('../src/sync.ts');
const { normalizeLoadedState } = await import('../mcp-server/store.ts');

const loaders: Record<string, (s: any) => any> = {
    app: (s) => { storageManager.setState(structuredClone(s), false); return storageManager.getState(); },
    gist: (s) => normalizeRemotePayload(JSON.stringify(s)),
    mcp: (s) => normalizeLoadedState(structuredClone(s)),
};

// A current file with something in every section.
const full: any = createDefaultState();
full.lineage = 'L1';
full.routines[0].habits = [{ id: 'h1', name: 'Read', duration: 20, time: '20m', type: 'daily', routineGoalId: null }];
full.plans.lifePlans = [{ id: 'm1', name: 'Plan', content: 'x', folderId: null, createdAt: '2026-12-01T00:00:00.000Z' }];
full.goals.life = [{ id: 'g1', name: 'Hajj', type: 'life' }];
full.goals.money = [{ id: 'g2', name: 'Car', type: 'money', cost: 5 }];
full.tasks.quick = [{ id: 't1', name: 'Call', completed: false, createdAt: '2026-12-01T00:00:00.000Z' }];
full.counters = [{ id: 'c1', name: 'Zikr', cadence: 'daily', targetCount: 33, todayCount: 3, backlog: 0, lastActiveDate: '2026-12-07', createdAt: 1 }];
full.milestones = { '2026-12-20': '**Launch**' };
full.coins = { entries: [{ id: 'e1', year: 2026, month: 11, amount: 100, source: 'Job' }], targets: { 2026: 1000 } };
full.quoteCollections = [{ id: 'qc1', name: 'Life', color: '#00BFFF' }];
full.quotes = [{ id: 'q1', text: 'Bismillah', author: 'Me', collectionId: 'qc1', isPublic: true, createdAt: '2026-12-01T00:00:00.000Z' }, { id: 'q2', text: 'Sabr' }];
full.settings.currency = 'INR';
assert.equal(stateProblem(full), null);

/** Every value in `expected` is still in `actual` (a loader may add defaults, never drop or change data). */
function assertKeeps(actual: any, expected: any, at: string): void {
    if (expected === null || typeof expected !== 'object') return assert.deepEqual(actual, expected, at);
    assert.ok(actual && typeof actual === 'object', `${at} missing`);
    for (const k of Object.keys(expected)) assertKeeps(actual[k], expected[k], `${at}.${k}`);
}

for (const [name, load] of Object.entries(loaders)) {
    const out = load(full);
    assert.equal(stateProblem(out), null, `${name}: whole state`);
    // updatedAt: the app stamps its own save time. lineage: a Gist pull drops it on purpose, so the next write takes the
    // local file's lineage (storageManager.queueLocalApiWrite) instead of marking the file as another history.
    const { updatedAt: _u, lineage, ...data } = full;
    assertKeeps(out, data, name);
    if (name !== 'gist') assert.equal(out.lineage, lineage, `${name}: lineage kept`);
}
ok('app, Gist and MCP loaders keep every section of a current file and return a whole state');

// An empty or very old file still loads into something every writer accepts.
for (const [name, load] of Object.entries(loaders)) {
    const out = load({ routines: [{ id: 'r', name: 'Old', habits: { daily: [{ id: 'h', name: 'x' }], weekly: [] } }], lifeGoals: [{ id: 'g', name: 'G' }], quickTasks: [] });
    assert.ok(Array.isArray(out.routines) && out.routines.length > 0, `${name}: routines kept`);
    assert.equal(typeof out.activeRoutineId, 'string', `${name}: activeRoutineId`);
    assert.ok(Array.isArray(out.goals.life) && Array.isArray(out.tasks.quick) && Array.isArray(out.counters), `${name}: sections are lists`);
}
ok('old flat files load into the canonical sections');

// One loader: every path is loadState, so they cannot drift apart again.
const { loadState } = await import('../src/utils/loadState.ts');
{
    // Fields a loader does not know yet survive inside settings (Phase 3 adds settings without touching 3 copies).
    const withNew: any = structuredClone(full); withNew.settings.askHowLong = false;
    for (const [name, load] of Object.entries(loaders)) assert.equal(load(withNew).settings.askHowLong, false, `${name}: unknown setting kept`);
    // A flat backup keeps its goals and tasks (the app loader used to drop them).
    const flat = loadState({ routines: [{ id: 'r', name: 'Old' }], lifeGoals: [{ id: 'g', name: 'G' }], moneyGoals: [{ id: 'm', name: 'M' }], quickTasks: [{ id: 't', name: 'T' }], coinsEntries: [{ id: 'e' }], currency: 'INR', allPlans: { r: [{ id: 'n' }] } });
    assert.equal(flat.goals.life[0].id, 'g'); assert.equal(flat.goals.money[0].id, 'm'); assert.equal(flat.tasks.quick[0].id, 't');
    assert.equal(flat.coins.entries[0].id, 'e'); assert.equal(flat.settings.currency, 'INR'); assert.equal(flat.plans.byRoutine.r[0].id, 'n');
    // An activeRoutineId that names no routine falls back to the first one (Gist used to keep a dangling id).
    assert.equal(loadState({ ...full, activeRoutineId: 'gone' }).activeRoutineId, full.routines[0].id);
    // An old export of whatchadoin_* string values loads; one unreadable key does not lose the others.
    const dict = loadState({ whatchadoin_routines: JSON.stringify([{ id: 'r9', name: 'Dict' }]), whatchadoin_active_routine_id: 'r9', whatchadoin_life_goals: '{broken', whatchadoin_quick_tasks: JSON.stringify([{ id: 't9' }]), whatchadoin_currency: 'EUR', whatchadoin_plans_r9: JSON.stringify([{ id: 'p9' }]) });
    assert.equal(dict.activeRoutineId, 'r9'); assert.equal(dict.tasks.quick[0].id, 't9'); assert.equal(dict.settings.currency, 'EUR'); assert.equal(dict.plans.byRoutine.r9[0].id, 'p9');
    // Junk loads as a default state every writer accepts.
    for (const junk of [null, 'x', [], {}]) assert.equal(stateProblem(loadState(junk)), null, `junk ${JSON.stringify(junk)}`);
}
{
    // Milestone migration: a file without milestonesPublic gets it from the old rule (tagged to a public goal/habit),
    // so nothing visible changes; later loads keep the saved flags and drop ones whose milestone is gone.
    const old: any = structuredClone(full); delete old.milestonesPublic; // a file from before the switch
    old.goals.life = [{ id: 'g1', name: 'Read Quran', isPublic: true }, { id: 'g3', name: 'Secret' }];
    old.milestones = { '2026-12-20': '**@Read-Quran** - **Khatm**\n\n**@Secret** - **x**\n\n**Plain**' };
    const migrated = loadState(old);
    assert.deepEqual(migrated.milestonesPublic, { '2026-12-20': ['read-quran|khatm'] });
    const kept = loadState({ ...old, milestonesPublic: { '2026-12-20': ['|plain', 'secret|x', 'gone|y'], '2026-12-21': ['z|z'] } });
    assert.deepEqual(kept.milestonesPublic, { '2026-12-20': ['|plain', 'secret|x'] }, 'saved flags win; orphans dropped');
    assert.deepEqual(loadState({ ...old, milestonesPublic: {} }).milestonesPublic, {}, 'an empty saved map is not re-derived');
    // a public habit of ANOTHER routine never made a milestone public (real case: "InMasjid" in an old routine)
    const other: any = structuredClone(old); other.goals.life = [];
    other.routines.push({ id: 'r-old', name: 'Old', habits: [{ id: 'hx', name: 'Read', isPublic: true }] });
    other.milestones = { '2026-12-20': '**@Read** - **Private plan**' };
    assert.deepEqual(loadState(other).milestonesPublic, {}, 'inactive routine does not leak');
}
ok('loadState: milestone Public flags migrate once from the old tag rule, then persist');
{
    // Timelog: per-routine logs move to the shared list once; a log an older build writes later is added, not lost.
    const old: any = structuredClone(full); delete old.timeLogs;
    old.routines[0].timeLogs = { '2026-10-13': [{ id: 'tl-1', startTime: '07:00', endTime: '23:00', desc: 'Overslept' }] };
    const moved = loadState(old);
    assert.deepEqual(moved.timeLogs.map((e: any) => e.id), ['tl-1']);
    assert.equal('timeLogs' in moved.routines[0]!, false, 'removed from the routine');
    const later = loadState({ ...structuredClone(moved), routines: [{ ...moved.routines[0], timeLogs: { '2026-12-01': [{ id: 'tl-2', startTime: '09:00', endTime: '10:00' }] } }] });
    assert.deepEqual(later.timeLogs.map((e: any) => e.id), ['tl-1', 'tl-2']);
    for (const [name, load] of Object.entries(loaders)) assert.deepEqual(load(moved).timeLogs, moved.timeLogs, `${name}: timeLogs kept`);
}
ok('loadState: time logs move from routines to one shared list, nothing dropped');
{
    // Quotes (D134): old {id, text} quotes load as Unsorted and private; junk is dropped; a quote whose collection is gone
    // is Unsorted; unknown keys are kept; id-less quotes get the same id on every load.
    const old = loadState({ ...structuredClone(full), quoteCollections: undefined, quotes: [{ id: '1', text: 'Get up.' }, { quote: 'Legacy key' }, { text: '  ' }, 'junk', null, { id: '2', text: 'x', collectionId: 'gone', isPublic: 'yes', extra: 7 }] });
    assert.deepEqual(old.quoteCollections, []);
    assert.deepEqual(old.quotes.map((q: any) => [q.text, q.collectionId, q.isPublic]), [['Get up.', undefined, undefined], ['Legacy key', undefined, undefined], ['junk', undefined, undefined], ['x', undefined, undefined]], 'a plain string is a quote; null and blank text are dropped');
    assert.equal((old.quotes[3] as any).extra, 7, 'unknown keys kept');
    assert.equal(old.quotes[1]!.id, loadState({ quotes: [{ quote: 'Legacy key' }] }).quotes[0]!.id, 'an id-less quote keeps one id across loads');
    // review 11: plain strings are quotes; numeric ids stay (as text)
    const hand = loadState({ quotes: ['Plain line', { id: 7, text: 'Numbered' }, '  '] }).quotes;
    assert.deepEqual(hand.map((q: any) => [q.text, typeof q.id]), [['Plain line', 'string'], ['Numbered', 'string']]);
    assert.equal(hand[1]!.id, '7');
    const cols = loadState({ quoteCollections: [{ id: 'a', name: ' Life ' }, { id: 'a', name: 'Dup' }, { id: '', name: 'x' }, { id: 'b' }, { id: 'c', name: 'Faith', color: 5 }] }).quoteCollections;
    assert.deepEqual(cols, [{ id: 'a', name: 'Life' }, { id: 'c', name: 'Faith' }]);
    for (const [name, load] of Object.entries(loaders)) assert.deepEqual([load(full).quotes, load(full).quoteCollections], [full.quotes, full.quoteCollections], `${name}: quotes and collections kept`);
    // sync merge: union by id, local wins; a quote whose collection neither side has is Unsorted
    const side = (quotes: any[], quoteCollections: any[]) => ({ ...structuredClone(full), quotes, quoteCollections });
    const m: any = granularUnionMerge(side([{ id: 'q1', text: 'Local edit', collectionId: 'qc1' }], [{ id: 'qc1', name: 'Life' }]),
        side([{ id: 'q1', text: 'Remote' }, { id: 'q9', text: 'From phone', collectionId: 'qc9' }, { id: 'q8', text: 'Orphan', collectionId: 'zz' }], [{ id: 'qc9', name: 'Phone' }]));
    assert.deepEqual(m.quotes.map((q: any) => [q.id, q.text, q.collectionId]), [['q1', 'Local edit', 'qc1'], ['q9', 'From phone', 'qc9'], ['q8', 'Orphan', undefined]]);
    assert.deepEqual(m.quoteCollections.map((c: any) => c.id), ['qc1', 'qc9']);
}
ok('quotes: old shape loads as Unsorted + private, junk dropped, collections sanitised, loaders keep both, sync merge unions by id');
{
    // The Quotes sheet's writes (components/quotes/quoteActions): the shared tools on the app state, each with an Undo
    // that puts back only what it changed (delete a collection, moving or deleting its quotes, then Undo).
    const { quoteAction } = await import('../src/components/quotes/quoteActions.ts');
    const toasts: any[] = [];
    (globalThis as any).window.dispatchEvent = (e: any) => { if (e.type === 'app:toast') toasts.push(e.init?.detail); return true; };
    storageManager.setState({ ...createDefaultState(), quoteCollections: [{ id: 'c1', name: 'Life' }], quotes: [{ id: 'a', text: 'One', collectionId: 'c1' }, { id: 'b', text: 'Two', collectionId: 'c1' }, { id: 'u', text: 'Free' }] } as any, false);
    const snapshot = structuredClone({ q: storageManager.getState().quotes, c: storageManager.getState().quoteCollections });
    for (const mode of ['move', 'delete'] as const) {
        quoteAction('delete_quote_collection', { collectionId: 'c1', quotes: mode });
        const st = storageManager.getState();
        assert.deepEqual([st.quoteCollections.length, st.quotes.length], [0, mode === 'move' ? 3 : 1], `${mode}: applied`);
        // an unrelated edit after the delete must survive the Undo
        storageManager.updateState((x: any) => ({ ...x, quotes: x.quotes.map((q: any) => (q.id === 'u' ? { ...q, text: 'Free, edited' } : q)) }));
        toasts.at(-1).undo();
        const back = storageManager.getState();
        assert.deepEqual(back.quoteCollections, snapshot.c, `${mode}: Undo brings the collection back`);
        assert.deepEqual(back.quotes.map((q: any) => [q.id, q.text, q.collectionId]), [['a', 'One', 'c1'], ['b', 'Two', 'c1'], ['u', 'Free, edited', undefined]], `${mode}: Undo puts the quotes back, the later edit stays`);
        storageManager.updateState((x: any) => ({ ...x, quotes: snapshot.q }));
    }
    assert.equal(quoteAction('delete_quote', { quoteId: 'nope' }), undefined, 'a refusal is a toast, not a throw');
    assert.match(toasts.at(-1).message, /not found/);
    // review 9 (D142): saving in Public Mode never answers with a private quote, and starts public
    const { saveQuote } = await import('../src/components/quotes/quoteActions.ts');
    const draft = (text: string) => ({ text, author: '', collectionId: '', newCollection: '' });
    const saved = saveQuote(draft('free'), true, []); // "Free" exists, private
    assert.ok(saved && !(saved as any).deduped && (saved as any).quote.isPublic === true, 'a public copy, not the private one');
    assert.equal(saveQuote(draft('FREE'), true, [{ text: 'free' }]), undefined, 'a public duplicate is caught');
    assert.equal(toasts.at(-1).message, 'That quote is already saved.');
}
ok('Quotes sheet: delete a collection (move / delete its quotes) and Undo, through the shared tools; a later edit survives the Undo');
ok('loadState: unknown settings kept, flat and whatchadoin_* backups load, dangling active routine fixed, junk → default');

// ---------- slim template blocks (Phase 3.2): slim at rest, full in memory, one loader ----------
{
    const { loadState: load } = await import('../src/utils/loadState.ts');
    const { storedState } = await import('../src/utils/templateBlocks.ts');
    const old = {
        activeRoutineId: 'r', goals: { life: [], money: [] },
        routines: [{
            id: 'r', name: 'R', routineGoals: [{ id: 'rg1', name: 'Fitness', color: '#111111' }],
            habits: [
                { id: 'h1', name: 'Boxing', desc: '', color: '', routineGoalId: 'rg1', routineGoalIds: ['rg1'], lifeGoalIds: [], moneyGoalIds: [], isPublic: true },
                { id: 'h2', name: 'Focus', desc: 'deep', color: '#00BFFF', routineGoalId: null, routineGoalIds: [], lifeGoalIds: [], moneyGoalIds: [], isPublic: false }
            ],
            templates: [{ id: 't', name: 'T', blocks: [
                { id: 'b1', name: 'Boxing', color: '#111111', startTime: 600, duration: 30, routineGoalId: 'h1', isPublic: true },
                { id: 'b2', name: 'Focus', color: '#FFCA3A', startTime: 420, duration: 240, routineGoalId: 'h2' },
                { id: 'b3', name: 'focus', color: '#FFCA3A', startTime: 900, duration: 60, routineGoalId: 'rg1' },
                { id: 'b4', name: 'Walk Pic', color: '#abcabc', startTime: 1000, duration: 10 }
            ] }, { id: 't2', name: 'T2', blocks: [
                { id: 'b5', name: 'Boxing', color: '#999999', startTime: 600, duration: 30, routineGoalId: 'h1' }
            ] }]
        }]
    };
    const st = load(old);
    const r = st.routines[0]!;
    const blocks = r.templates[0]!.blocks as any[];
    assert.deepEqual(blocks.map(b => [b.id, b.habitId, b.name, b.color]), [
        ['b1', 'h1', 'Boxing', '#111111'], ['b2', 'h2', 'Focus', '#FFCA3A'], ['b3', 'h2', 'Focus', '#FFCA3A'], ['b4', undefined, 'Walk Pic', '#abcabc']
    ], 'old blocks point at their habit by id (or by name when they held a routine goal id); a free block keeps its own name');
    assert.ok(blocks.every(b => !('routineGoalId' in b)), 'the misleading block field is gone');
    const focus = (r.habits as any[]).find(h => h.id === 'h2');
    assert.equal(focus.color, '#FFCA3A', 'a habit takes the colour its blocks showed on My Day (nothing visible changes)');
    assert.equal((r.habits as any[]).find(h => h.id === 'h1').color, '', 'a habit whose blocks showed its goal colour keeps following the goal (a 1:1 tie keeps the habit\'s own)');
    assert.deepEqual([blocks[0].isPublic, blocks[1].isPublic], [true, false], 'Public switch comes from the habit');

    const saved = storedState(st);
    const sb = saved.routines[0]!.templates[0]!.blocks as any[];
    assert.deepEqual(sb[0], { id: 'b1', startTime: 600, duration: 30, habitId: 'h1' }, 'at rest a habit block is {id, habitId, startTime, duration}');
    assert.deepEqual(sb[3], { id: 'b4', name: 'Walk Pic', color: '#abcabc', startTime: 1000, duration: 10 }, 'a free block keeps its name and colour');
    assert.deepEqual(Object.keys((saved.routines[0]!.habits as any[])[0]).sort(), ['id', 'isPublic', 'name', 'routineGoalId', 'routineGoalIds'].sort(), 'empty habit defaults are not written');
    assert.deepEqual(load(JSON.parse(JSON.stringify(saved))), load(st), 'a saved file loads back to the same state');

    const renamed = { ...st, routines: [{ ...r, habits: (r.habits as any[]).map(h => h.id === 'h2' ? { ...h, name: 'Deep Work', color: '#222222' } : h) }] };
    assert.deepEqual((load(renamed).routines[0]!.templates[0]!.blocks as any[]).filter(b => b.habitId === 'h2').map(b => [b.name, b.color]),
        [['Deep Work', '#222222'], ['Deep Work', '#222222']], 'renaming or recolouring a habit changes its blocks with no copy code');
    assert.equal(JSON.stringify(storedState(load(saved))), JSON.stringify(saved), 'stable: loading and saving again writes the same bytes');
    // review fixes: a bundle with no colour keeps its block's colour; placeholder colours on old blocks never replace a habit's goal colour
    const withBundle = load({ ...old, routines: [{ ...old.routines[0], habitBundles: [{ id: 'bu', name: 'Stack', items: [{ id: 'i', habitId: 'h1', name: 'Boxing', duration: 10 }] }],
        templates: [{ id: 't', name: 'T', blocks: [{ id: 'bb', name: 'Stack', color: '#00ff00', startTime: 60, duration: 10, isBundle: true, bundleId: 'bu', subBlocks: [{ id: 's', habitId: 'h1', name: 'Boxing', duration: 10, startTimeOffset: 0 }] }] }] }] });
    assert.equal((load(JSON.parse(JSON.stringify(storedState(withBundle)))).routines[0]!.templates[0]!.blocks[0] as any).color, '#00ff00', 'a bundle block keeps its own colour when the bundle has none');
    const sentinel = load({ ...old, routines: [{ ...old.routines[0], templates: [{ id: 't', name: 'T', blocks: [
        { id: 'x1', name: 'Boxing', color: 'var(--text-strong)', startTime: 1, duration: 5, routineGoalId: 'h1' },
        { id: 'x2', name: 'Boxing', color: '#3498db', startTime: 9, duration: 5, routineGoalId: 'h1' }] }] }] });
    assert.equal((sentinel.routines[0]!.habits as any[]).find(h => h.id === 'h1').color, '', 'placeholder block colours (var(...), the old #3498db default) never replace the goal colour');

    // in the app every edit goes through storageManager.updateState: blocks follow a rename at once, not on the next reload
    storageManager.setState(st as any, false);
    storageManager.updateState((s: any) => ({ ...s, routines: s.routines.map((x: any) => ({ ...x, habits: x.habits.map((h: any) => h.id === 'h1' ? { ...h, name: 'Sparring' } : h) })) }));
    assert.equal((storageManager.getState().routines[0]!.templates[0]!.blocks as any[])[0].name, 'Sparring', 'updateState fills blocks from the renamed habit');
    assert.equal(JSON.parse(localStorage.getItem('whatchadoin_state')!).routines[0].templates[0].blocks[0].name, undefined, 'localStorage holds the slim form too');
}
ok('loadState: template blocks slim at rest ({id, habitId, startTime, duration}), name/colour/public from the habit, old files migrate once');

// one runner for the shared timelog tools (audit Phase 3 note 2): the assistant gets the error, the app's buttons get a toast
{
    const { applyTool, runTool } = await import('../src/services/sharedTools.ts');
    const st0 = createDefaultState();
    st0.routines[0]!.habits = [{ id: 'hb', name: 'Boxing', time: '60' }] as any;
    storageManager.setState(st0 as any, false);
    const started = applyTool('start_timer', { habit: 'Boxing' });
    assert.equal(started.success, true);
    assert.equal(storageManager.getState().timer?.habitId, 'hb', 'the result is saved through storageManager');
    assert.throws(() => applyTool('start_timer', { habit: 'Nope' }), /No habit "Nope"/, 'the assistant sees the refusal');
    assert.throws(() => applyTool('fly' as any, {}), /Unknown tool/);
    assert.equal(runTool('start_timer', { habit: 'Nope' }), undefined, 'buttons: refusal becomes a toast, never a throw');
}
ok('shared tool runner: one applyTool (services/sharedTools); runTool only adds the toast');

{
    // D109: a merge keeps each item's carried over from the side whose total wins, so the umbrella stays their sum.
    const c = { id: 'fz', name: 'FZ', cadence: 'daily', targetCount: 200, stepOrder: 'any', createdAt: 0, lastActiveDate: '2026-12-10', todayEvents: [] };
    const side = (counter: any) => ({ ...structuredClone(full), counters: [counter] });
    const loc = side({ ...c, backlog: 1, todayCount: 5, steps: [{ name: 'A', target: 100, done: 5, owed: 1 }, { name: 'B', target: 100 }] });
    const rem = side({ ...c, backlog: 30, todayCount: 2, steps: [{ name: 'A', target: 100, done: 2, owed: 10 }, { name: 'B', target: 100, owed: 20 }] });
    const m: any = granularUnionMerge(loc, rem).counters.find((x: any) => x.id === 'fz');
    assert.equal(m.backlog, 30);
    assert.deepEqual(m.steps.map((x: any) => [x.done || 0, x.owed || 0]), [[5, 10], [0, 20]]);
    ok('sync merge: item carried over follows the winning total; today per item = larger side');
}

{
    // D117: a log line that grew on one side (taps joined) keeps its latest version, once; newest first
    const c = { id: 'w', name: 'W', cadence: 'daily', targetCount: 10, createdAt: 0, lastActiveDate: '2026-12-10', backlog: 0, todayCount: 13 };
    const side = (events: any[]) => ({ ...structuredClone(full), counters: [{ ...c, todayEvents: events }] });
    const old = { id: 'e1', timestamp: 1000, timeStr: '07:04', amount: 5, why: 'A' };
    const grown = { ...old, timestamp: 9000, amount: 13 };
    const other = { id: 'e2', timestamp: 5000, timeStr: '07:04', amount: 2, why: 'B' };
    const m: any = granularUnionMerge(side([grown]), side([other, old])).counters[0];
    assert.deepEqual(m.todayEvents.map((e: any) => [e.id, e.amount]), [['e1', 13], ['e2', 2]], 'one line per id, the grown one, newest first');
    ok('sync merge: joined log lines dedupe by id (latest wins), newest first');
}

console.log(`\nverify-sync-and-schema: ${passedCount()} checks passed`);
process.exit(0);

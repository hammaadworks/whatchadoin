// Phase 4: every tool written once (src/tools/<area>.ts), pure `(state, inputs, ctx) => {state?, result}`; the MCP server,
// the browser (WebMCP), the in-app assistant and the app's own buttons all run these. Run: pnpm test:tools
import assert from 'node:assert/strict';
import { ok, passedCount } from './_harness.ts';
import { createDefaultState, loadState } from '../src/utils/loadState.ts';
import { sharedTools } from '../src/tools/index.ts';

let n = 0;
const ctx = { newId: () => `id${++n}`, now: new Date('2026-12-07T10:00:00Z'), today: '2026-12-07' };
const run = (name: string, s: any, i: any = {}) => (sharedTools as any)[name](s, i, ctx);

// ---------- tasks ----------
{
    let s: any = createDefaultState();
    let out = run('add_quick_task', s, { name: '  Buy dates ' });
    s = out.state;
    assert.deepEqual(s.tasks.quick[0], { id: 'id1', name: 'Buy dates', completed: false, isPublic: false, createdAt: '2026-12-07T10:00:00.000Z' }, 'newest first, trimmed, starts private (D108)');
    out = run('add_quick_task', s, { text: 'buy  DATES' });
    assert.equal(out.result.deduped, true, 'same open task twice is one task (normalized name)');
    assert.equal(out.state, undefined, 'a dedupe writes nothing');
    assert.equal(run('add_quick_task', s, { name: 'Buy dates', allowDuplicate: true }).state.tasks.quick.length, 2);
    assert.equal(run('add_quick_task', s, { name: 'X', clientId: 'id1' }).result.deduped, true, 'clientId names the item');
    assert.throws(() => run('add_quick_task', s, { name: ' ' }), /name is required/);
    s = run('toggle_quick_task', s, { name: 'buy dates' }).state;
    assert.equal(s.tasks.quick[0].completed, true);
    assert.equal(s.tasks.quick[0].completedAt, '2026-12-07T10:00:00.000Z');
    assert.equal(run('add_quick_task', s, { name: 'Buy dates' }).result.deduped, undefined, 'a done task does not block adding it again');
    const reopened = run('toggle_quick_task', s, { taskId: 'id1', completed: false }).state.tasks.quick[0];
    assert.deepEqual([reopened.completed, 'completedAt' in reopened], [false, false]);
    const read = run('read_quick_tasks', s).result;
    assert.deepEqual([read.totalTasks, read.pendingCount, read.completedCount], [1, 0, 1]);
    const cleared = run('clear_completed_tasks', s);
    assert.deepEqual([cleared.result.clearedCount, cleared.state.tasks.quick.length], [1, 0]);
    assert.equal(run('clear_completed_tasks', cleared.state).state, undefined, 'nothing to clear writes nothing');
    assert.throws(() => run('delete_quick_task', s, { name: 'nope' }), /not found/);
    assert.equal(run('delete_quick_task', s, { taskId: 'id1' }).state.tasks.quick.length, 0);
}
ok('tasks: add (dedupe, clientId, public), toggle, read, clear, delete');

// ---------- coins (MCP rules: date/defaults, dedupe, clientId; app rules: amount >= 0, a source or "No earnings" for 0) ----------
{
    let s: any = createDefaultState();
    let out = run('add_coins_entry', s, { date: '2026-11-15', amount: '25000', source: ' Client A ' });
    s = out.state;
    assert.deepEqual(s.coins.entries[0], { id: out.result.entry.id, year: 2026, month: 11, amount: 25000, source: 'Client A' }, 'year/month from date, amount a number, source trimmed, private (no key)');
    assert.equal(run('add_coins_entry', s, { year: 2026, month: 11, amount: 25000, source: 'client a' }).result.deduped, true, 'same month+source+amount is one entry');
    assert.equal(run('add_coins_entry', s, { year: 2026, month: 11, amount: 25000, source: 'Client A', allowDuplicate: true }).state.coins.entries.length, 2);
    assert.equal(run('add_coins_entry', s, { amount: 0, year: 2026, month: 10 }).state.coins.entries[1].source, 'No earnings', 'a zero month needs no source');
    assert.equal(run('add_coins_entry', s, { amount: 5, year: 2026, month: 10, source: 'X', isPublic: true }).state.coins.entries[1].isPublic, true, 'an explicit Public choice wins');
    assert.throws(() => run('add_coins_entry', s, { amount: -5, year: 2026, month: 10, source: 'X' }), /0 or more/);
    assert.throws(() => run('add_coins_entry', s, { amount: 5, year: 2026, month: 10 }), /source is required/);
    assert.throws(() => run('add_coins_entry', s, { amount: 5, year: 2026, month: 13, source: 'X' }), /month/);
    assert.throws(() => run('add_coins_entry', s, { source: 'X' }), /amount is required/);
    s = run('set_coins_target', s, { year: 2026, target: '300000' }).state;
    assert.equal(s.coins.targets['2026'], 300000);
    assert.throws(() => run('set_coins_target', s, { year: 2026, target: 'lots' }), /target/);
    const read = run('read_coins', s, { includeEntries: true }).result;
    assert.equal(read.coinsEntries.length, 1);
    assert.equal(read.coinsTargets['2026'], 300000);
    assert.throws(() => run('delete_coins_entry', s, {}), /entryId/);
    assert.throws(() => run('delete_coins_entry', s, { source: 'nobody' }), /not found/);
    assert.equal(run('delete_coins_entry', s, { year: 2026, month: 11, source: 'client' }).state.coins.entries.length, 0);
}
ok('coins: add (date, dedupe, validation, No earnings, Public), target, read, delete');

// ---------- counters (MCP rules; the rollover/items/merge cases are in verify-mcp #7-7c) ----------
{
    let s: any = createDefaultState();
    s = run('add_counter', s, { name: 'Pushups', targetCount: 50 }).state;
    assert.equal(run('add_counter', s, { name: 'pushups' }).result.deduped, true);
    s = run('update_counter', s, { name: 'Pushups', delta: 20, why: 'morning' }).state;
    assert.deepEqual([s.counters[0].todayCount, s.counters[0].todayEvents[0].why], [20, 'morning']);
    assert.equal(run('update_counter', s, { name: 'Pushups', delta: -99 }).state.counters[0].todayCount, 0, 'never below 0');
    assert.throws(() => run('update_counter', s, { name: 'Pushups', delta: 'x' }), /delta must be a number/);
    const reset = run('reset_counter', s, { name: 'Pushups' }).state.counters[0];
    assert.deepEqual([reset.todayCount, reset.todayEvents[0].amount, reset.todayEvents[0].why], [0, -20, 'Manual reset'], 'reset is logged');
    assert.equal(run('reset_counter', { ...s, counters: [{ ...s.counters[0], backlog: 30 }] }, { name: 'Pushups', clearBacklog: true }).state.counters[0].backlog, 0);
    const edited = run('edit_counter', s, { name: 'Pushups', targetCount: 60 }).state.counters[0];
    assert.deepEqual(edited.targetHistory, [{ effectiveDate: '2026-12-07', targetCount: 60 }], 'a new target counts from today');
    assert.equal(run('edit_counter', s, { name: 'Pushups' }).state, undefined, 'nothing to change writes nothing');
    assert.equal(run('delete_counter', s, { name: 'pushups' }).state.counters.length, 0);
    assert.equal(run('read_counters', s).result.counters[0].todayCount, 20);
}
ok('counters: add (dedupe), update (clamp, why), reset (logged, backlog), edit target from today, read, delete');

// ---------- quotes with collections (D134), currency ----------
{
    let s: any = createDefaultState();
    s = run('add_quote', s, { text: ' Keep going. ', author: 'Me' }).state;
    assert.equal(run('add_quote', s, { quote: 'keep going.' }).result.deduped, true, 'same text (normalised) is one quote');
    assert.equal(run('add_quote', s, { text: 'Other', clientId: s.quotes[0].id }).result.deduped, true, 'clientId names the quote');
    assert.deepEqual(s.quotes[0], { id: s.quotes[0].id, text: 'Keep going.', author: 'Me', createdAt: '2026-12-07T10:00:00.000Z' }, 'Unsorted and private by default (D108)');
    // a collection named on add is created once; "life" finds "Life" afterwards
    let out = run('add_quote', s, { text: 'Patience is light.', collection: 'Life' });
    s = out.state;
    assert.equal(s.quoteCollections.length, 1);
    assert.match(out.result.message, /new collection Life/);
    s = run('add_quote', s, { text: 'Start small.', collection: 'life', isPublic: true }).state;
    assert.equal(s.quoteCollections.length, 1, 'a name in any case finds the collection');
    const life = s.quoteCollections[0];
    assert.equal(s.quotes[2].collectionId, life.id);
    assert.equal(s.quotes[2].isPublic, true, 'an explicit Public choice wins');
    // read: filter by collection, Unsorted, search; counts
    assert.deepEqual(run('read_quotes', s, { collection: 'LIFE' }).result.quotes.map((q: any) => q.text), ['Patience is light.', 'Start small.']);
    assert.deepEqual(run('read_quotes', s, { collection: 'Unsorted' }).result.quotes.map((q: any) => [q.text, q.collection]), [['Keep going.', 'Unsorted']]);
    assert.deepEqual(run('read_quotes', s, { search: 'me' }).result.quotes.map((q: any) => q.text), ['Keep going.'], 'search covers the author');
    assert.throws(() => run('read_quotes', s, { collection: 'Nope' }), /No quote collection/);
    assert.deepEqual(run('read_quote_collections', s).result.collections.map((c: any) => [c.name, c.count]), [['Life', 2], ['Unsorted', 1]]);
    // edit: text, author removed, move (a new name creates), back to Unsorted, public switch
    s = run('edit_quote', s, { quote: 'keep going', text: 'Keep going, gently.', author: '' }).state;
    assert.deepEqual([s.quotes[0].text, 'author' in s.quotes[0]], ['Keep going, gently.', false]);
    s = run('edit_quote', s, { quoteId: s.quotes[0].id, collection: 'Motivation', isPublic: true }).state;
    const mot = s.quoteCollections.find((c: any) => c.name === 'Motivation');
    assert.deepEqual([s.quotes[0].collectionId, s.quotes[0].isPublic], [mot.id, true]);
    s = run('edit_quote', s, { quoteId: s.quotes[0].id, collection: 'unsorted', isPublic: false }).state;
    assert.deepEqual(['collectionId' in s.quotes[0], 'isPublic' in s.quotes[0]], [false, false]);
    assert.throws(() => run('edit_quote', s, { quote: 'a' }), /2 quotes contain|quotes contain/, 'an ambiguous part asks for more');
    assert.throws(() => run('edit_quote', s, { quoteId: s.quotes[0].id, text: ' ' }), /cannot be empty/);
    // collections: add, rename (clash refused), recolour, colour removed, idempotent by name
    s = run('set_quote_collection', s, { name: 'Faith', color: '#00BFFF' }).state;
    assert.equal(run('set_quote_collection', s, { name: 'faith' }).state, undefined, 'naming an existing one changes nothing');
    assert.throws(() => run('set_quote_collection', s, { name: 'Faith', newName: 'life' }), /already exists/);
    assert.throws(() => run('set_quote_collection', s, { name: 'Unsorted' }), /pick another name/);
    s = run('set_quote_collection', s, { name: 'Faith', newName: 'Deen', color: '' }).state;
    assert.deepEqual(s.quoteCollections.find((c: any) => c.name === 'Deen'), { id: s.quoteCollections[2].id, name: 'Deen' });
    // delete a collection: move (default) keeps its quotes as Unsorted; delete takes them
    const moved = run('delete_quote_collection', s, { collection: 'Life' });
    assert.deepEqual([moved.state.quoteCollections.length, moved.state.quotes.length, moved.state.quotes.filter((q: any) => !q.collectionId).length], [2, 3, 3]);
    assert.match(moved.result.message, /2 quotes moved to Unsorted/);
    const gone = run('delete_quote_collection', s, { collectionId: life.id, quotes: 'delete' });
    assert.deepEqual(gone.state.quotes.map((q: any) => q.text), ['Keep going, gently.']);
    assert.throws(() => run('delete_quote_collection', s, { collection: 'Nope' }), /No quote collection/);
    // quote of the day: stable per date and per collection, independent of list order, changes by day
    const many: any = { ...s, quotes: Array.from({ length: 30 }, (_, k) => ({ id: `q${k}`, text: `Line ${k}`, ...(k % 2 ? { collectionId: life.id } : {}) })) };
    const pick = (st: any, i: any) => run('quote_of_the_day', st, i).result.quote?.id;
    const a = pick(many, { date: '2026-12-07' });
    assert.equal(pick({ ...many, quotes: [...many.quotes].reverse() }, { date: '2026-12-07' }), a, 'order does not matter');
    assert.equal(pick(many, {}), a, 'default date = today');
    const days = new Set(Array.from({ length: 10 }, (_, d) => pick(many, { date: `2026-12-${String(d + 10).padStart(2, '0')}` })));
    assert.ok(days.size > 3, 'different days pick different quotes');
    const fromLife = pick(many, { date: '2026-12-07', collection: 'Life' });
    assert.ok(many.quotes.find((q: any) => q.id === fromLife).collectionId === life.id, 'from one collection only');
    assert.equal(pick(many, { date: '2026-12-07', collection: 'Life' }), fromLife);
    assert.equal(run('quote_of_the_day', createDefaultState(), {}).result.quote, null);
    assert.match(run('quote_of_the_day', createDefaultState(), {}).result.message, /No quotes saved/);
    // delete a quote: exact text, or the one quote containing the words
    assert.equal(run('delete_quote', s, { text: 'start small.' }).state.quotes.length, 2);
    assert.throws(() => run('delete_quote', s, { text: 'nope' }), /not found/);

    assert.equal(run('set_currency', s, { currency: ' inr ' }).state.settings.currency, 'INR');
    assert.throws(() => run('set_currency', s, { currency: 'rupees' }), /3-letter/);
}
ok('quotes: add (dedupe, clientId, collection by name creates once, any case), read (filter, search, counts), edit, collections (add, rename, recolour, delete move/delete), quote of the day stable; currency');
{
    // Public Mode (D134): public quotes only, and only the collections that hold one
    const { publicState } = await import('../src/utils/publicState.ts');
    const s: any = { ...createDefaultState(), quoteCollections: [{ id: 'c1', name: 'Life' }, { id: 'c2', name: 'Secret' }],
        quotes: [{ id: 'a', text: 'Open', collectionId: 'c1', isPublic: true }, { id: 'b', text: 'Hidden', collectionId: 'c2' }, { id: 'c', text: 'Also hidden', collectionId: 'c1' }] };
    const p = publicState(s);
    assert.deepEqual([p.quotes.map((q: any) => q.id), p.quoteCollections.map((c: any) => c.id)], [['a'], ['c1']]);
    assert.deepEqual(run('read_quotes', p).result.quotes.map((q: any) => q.text), ['Open'], 'a read in Public Mode sees public quotes only');
    assert.equal(run('quote_of_the_day', p, {}).result.quote.id, 'a');
    assert.throws(() => run('read_quotes', p, { collection: 'Secret' }), /No quote collection/, 'a private collection does not exist in Public Mode');
    // review 8: an unknown collectionId is refused (never a collection named like the id); a name still creates
    assert.throws(() => run('add_quote', s, { text: 'New', collectionId: 'c-typo' }), /No quote collection with id "c-typo"/);
    assert.throws(() => run('edit_quote', s, { quoteId: 'a', collectionId: 'c-typo' }), /No quote collection with id/);
    assert.equal(run('add_quote', s, { text: 'New', collectionId: 'c1' }).state.quotes.at(-1).collectionId, 'c1');
    assert.equal(run('add_quote', s, { text: 'New', collectionId: 'Unsorted' }).state.quotes.at(-1).collectionId, undefined);
    assert.deepEqual(run('add_quote', s, { text: 'New', collection: 'Fresh' }).state.quoteCollections.map((c: any) => c.name), ['Life', 'Secret', 'Fresh']);
    assert.equal(run('delete_quote', s, { quoteId: 'b' }).result.quote.id, 'b', 'delete says which quote went');
}
ok('quotes in Public Mode: public quotes, and only collections that hold one; an unknown collectionId is refused (review 8)');

// ---------- milestones (dedupe, Public switch by identity, delete ONE) and bundles ----------
{
    let s: any = createDefaultState();
    s = run('set_milestone', s, { date: '2026-12-20', name: 'Ship', tag: 'parkpins', desc: 'v1', isPublic: true }).state;
    s = run('set_milestone', s, { date: '2026-12-20', name: 'Ship docs' }).state;
    assert.equal(s.milestones['2026-12-20'], '**@parkpins** - **Ship**\nv1\n\n**Ship docs**');
    assert.deepEqual(s.milestonesPublic, { '2026-12-20': ['parkpins|ship'] }, 'public only when chosen (milestones start private)');
    assert.equal(run('set_milestone', s, { date: '2026-12-20', name: 'Ship docs' }).result.deduped, true);
    const one = run('delete_milestone', s, { date: '2026-12-20', name: 'ship' }).state;
    assert.equal(one.milestones['2026-12-20'], '**Ship docs**', 'deletes ONE block, never every block holding the words');
    assert.deepEqual(one.milestonesPublic, {}, 'its Public switch goes with it');
    assert.equal(run('delete_milestone', s, { date: '2026-12-20' }).state.milestones['2026-12-20'], undefined, 'no name: the whole date');
    assert.throws(() => run('delete_milestone', s, { date: '2026-12-21' }), /No milestones/);
    assert.equal(run('read_milestones', s, { filter: 'docs' }).result.totalMilestones, 1);

    s.routines[0].habits = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
    s.routines[0].habitBundles = [{ id: 'bu', name: 'Morning stack', items: [{ habitId: 'a' }, { habitId: 'b' }] }];
    s = run('toggle_habit_bundle', s, { name: 'morning stack', date: '2026-12-07' }).state;
    assert.deepEqual([s.routines[0].dailyLogs['2026-12-07'].a, s.routines[0].dailyLogs['2026-12-07'].b], [true, true]);
    assert.equal(run('toggle_habit_bundle', s, { bundleId: 'bu', date: '2026-12-07' }).result.completed, false, 'all done: flips to undone');
    assert.equal(run('read_habit_bundles', s).result.totalBundles, 1);
}
ok('milestones (dedupe, Public by identity, delete one) and habit bundles (tick all, flip)');

// ---------- goals (routine/life/money; dedupe of open goals; note links stay in the vault) ----------
{
    let s: any = createDefaultState();
    let out = run('add_life_goal', s, { name: 'Hajj', noteLink: '/wiki/goals/Hajj.md', cost: '500000' });
    s = out.state;
    assert.deepEqual([out.result.goal.noteLink, out.result.goal.cost, out.result.goal.isPublic], ['wiki/goals/Hajj.md', 500000, false]);
    assert.equal(run('add_life_goal', s, { name: 'hajj' }).result.deduped, true);
    assert.throws(() => run('add_life_goal', s, { name: 'X', noteLink: '../secret.md' }), /vault-relative/);
    s = run('add_routine_goal', s, { name: 'Master LLD', color: '#f09628' }).state;
    assert.equal(s.routines[0].routineGoals[0].color, '#F09628', 'colour through the one rule (hex, upper case)');
    assert.throws(() => run('add_money_goal', s, { name: 'Bike' }), /name and cost/);
    s = run('add_money_goal', s, { name: 'Bike', cost: 90000 }).state;
    s = run('toggle_goal', s, { name: 'bike' }).state;
    assert.deepEqual([s.goals.money[0].completed, typeof s.goals.money[0].completedAt], [true, 'string']);
    assert.equal(run('add_money_goal', s, { name: 'Bike', cost: 1 }).result.deduped, undefined, 'a completed goal does not block a new one');
    s = run('edit_goal', s, { name: 'Hajj', newName: 'Hajj 2027', noteLink: '' }).state;
    assert.deepEqual([s.goals.life[0].name, 'noteLink' in s.goals.life[0]], ['Hajj 2027', false], "noteLink '' unlinks");
    assert.equal(run('delete_goal', s, { name: 'lld', type: 'routine' }).state.routines[0].routineGoals.length, 0, 'by part of the name, within a type');
    assert.throws(() => run('delete_goal', s, { name: 'lld', type: 'life' }), /not found/);
}
ok('goals: add (3 lists, dedupe, note link, colour), toggle, edit, delete by type');

// ---------- habits (MCP rules; colour Auto by default) ----------
{
    let s: any = createDefaultState();
    s.routines[0].templates = [{ id: 'tw', name: 'Weekday', blocks: [] }];
    s.routines[0].dayMapping = { Monday: 'tw' };
    let out = run('add_habit', s, { name: 'Boxing', time: '1:15', days: ['mon'], linkedRoutineGoalId: 'g1', tags: 'Asr, fitness' });
    s = out.state;
    const h = s.routines[0].habits[0];
    assert.deepEqual([h.duration, h.time, h.templateIds, h.routineGoalId, h.color, h.isPublic, h.startDate, h.tags], [75, '75m', ['tw'], 'g1', undefined, false, '2026-12-07', ['asr', 'fitness']]);
    assert.equal(run('add_habit', s, { name: 'boxing' }).result.deduped, true);
    assert.throws(() => run('add_habit', s, { name: 'X', days: ['tue'] }), /Tuesday has no template/);
    s = run('edit_habit', s, { name: 'Boxing', newName: 'Sparring', carryOver: false, startDate: '', tags: '' }).state;
    const e = s.routines[0].habits[0];
    assert.deepEqual([e.name, e.carryOver, 'startDate' in e, 'tags' in e], ['Sparring', false, false, false]);
    assert.throws(() => run('edit_habit', s, { name: 'Sparring', startDate: 'soon' }), /YYYY-MM-DD/);
    s = run('toggle_habit_log', s, { name: 'sparring', date: '2026-12-07' }).state;
    assert.equal(s.routines[0].dailyLogs['2026-12-07'][e.id], true);
    assert.equal(run('delete_habit', s, { habitId: e.id }).state.routines[0].habits.length, 0);
    const weekly: any = { ...s, routines: [{ ...s.routines[0], habits: { daily: [], weekly: [] } }] };
    assert.equal(run('add_habit', weekly, { name: 'Long run', type: 'weekly' }).state.routines[0].habits.weekly.length, 1, 'the old {daily, weekly} shape still works');
}
ok('habits: add (duration, days → templates, links, Auto colour, public, tags), dedupe, edit, toggle, delete, old shape');

// ---------- routines ----------
{
    let s: any = createDefaultState();
    let out = run('create_routine', s, { name: 'Trains', desc: 'Dec' });
    s = out.state;
    const r = out.result.routine;
    assert.equal(s.activeRoutineId, r.id, 'a new routine becomes active');
    assert.deepEqual([new Set(Object.values(r.dayMapping)).size, r.templates.length, r.start], [1, 1, '2026-12-07'], 'one schedule used every day');
    assert.notEqual(r.templates[0].id, 't1', 'template ids are unique, not a shared literal');
    assert.throws(() => run('create_routine', s, { name: 'Life' }), /memo word/);
    const again = run('create_routine', { ...s, activeRoutineId: s.routines[0].id }, { name: 'trains' });
    assert.deepEqual([again.result.deduped, again.state.activeRoutineId], [true, r.id], 'same name: switches to it');
    s = run('switch_routine', s, { name: s.routines[0].name }).state;
    assert.equal(s.activeRoutineId, s.routines[0].id);
    s = run('edit_routine', s, { routineId: r.id, name: 'Trains 2', end: '2026-12-31' }).state;
    assert.deepEqual([s.routines[1].name, s.routines[1].end], ['Trains 2', '2026-12-31']);
    assert.throws(() => run('edit_routine', s, { gistCounterIds: ['nope'] }), /Unknown counter/);
    assert.throws(() => run('delete_routine', s, { routineId: r.id }), /archive it first/);
    s = run('archive_routine', { ...s, activeRoutineId: r.id }, { routineId: r.id }).state;
    assert.deepEqual([s.routines[1].archivedAt, s.activeRoutineId], ['2026-12-07', s.routines[0].id], 'archiving the active routine activates a live one');
    assert.throws(() => run('switch_routine', s, { routineId: r.id }), /archived; restore/);
    assert.throws(() => run('archive_routine', s, { routineId: s.routines[0].id }), /only active routine/);
    assert.equal(run('read_state', s, {}).result.routines[1].archivedAt, '2026-12-07', 'read_state shows archived');
    const restored = run('archive_routine', s, { routineId: r.id, archived: false }).state;
    assert.equal('archivedAt' in restored.routines[1], false, 'restore drops the field');
    const back = run('create_routine', s, { name: 'Trains 2' });
    assert.deepEqual([back.result.deduped, 'archivedAt' in back.state.routines[1], back.state.activeRoutineId], [true, false, r.id], 'same name restores an archived routine');
    s = run('delete_routine', s, { routineId: r.id }).state;
    assert.deepEqual([s.routines.length, s.activeRoutineId], [1, s.routines[0].id], 'an archived routine deletes; the active one stays');
    const all = loadState({ ...s, routines: [{ ...s.routines[0], archivedAt: '2026-12-01' }] });
    assert.equal(all.routines[0].archivedAt, undefined, 'loading never leaves every routine archived');
    const twoArch = loadState({ ...restored, activeRoutineId: r.id, routines: [restored.routines[0], { ...restored.routines[1], archivedAt: '2026-12-01' }] });
    assert.equal(twoArch.activeRoutineId, restored.routines[0].id, 'loading never keeps an archived routine active');
}
ok('routines: create (active, one schedule, unique ids, memo words refused, same name switches/restores), switch, edit, archive/restore, delete archived only');

// ---------- schedule: templates, day mapping, blocks (one day changes alone) ----------
{
    let s: any = createDefaultState();
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    s.routines[0].templates = [{ id: 'tw', name: 'Week', blocks: [] }];
    s.routines[0].dayMapping = Object.fromEntries(days.map((d) => [d, 'tw']));
    s.routines[0].habits = [{ id: 'hb', name: 'Boxing', time: '30m', duration: 30 }, { id: 'hz', name: 'Zikr', duration: 10 }];
    assert.throws(() => run('schedule_myday_block', s, { name: 'Gym', startTime: '17:00', duration: 30 }), /Create the habit first/);
    let out = run('schedule_myday_block', s, { name: 'boxing', startTime: '5:10 PM', duration: '30m', day: 'mon' });
    s = out.state;
    let r = s.routines[0];
    assert.notEqual(r.dayMapping.Monday, 'tw', 'Monday got its own copy of the shared template');
    assert.equal(r.dayMapping.Tuesday, 'tw', 'the other days keep theirs');
    const mon = r.templates.find((t: any) => t.id === r.dayMapping.Monday);
    assert.deepEqual(mon.blocks.map((b: any) => [b.habitId, b.startTime, b.duration]), [['hb', 1030, 30]]);
    assert.equal(run('schedule_myday_block', s, { name: 'Boxing', startTime: '17:10', duration: 30, day: 'Monday' }).result.deduped, true);
    out = run('schedule_myday_block', s, { name: 'Zikr', startTime: '17:20', duration: 10, day: 'Monday' });
    assert.match(out.result.message, /Overlaps with 'Boxing'/);
    s = out.state;
    s = run('move_block', s, { habitName: 'Zikr', fromDay: 'Monday', toDay: 'Tuesday', toTime: '18:00' }).state;
    r = s.routines[0];
    const tue = r.templates.find((t: any) => t.id === r.dayMapping.Tuesday);
    assert.deepEqual(tue.blocks.map((b: any) => [b.name, b.startTime, 'color' in b]), [['Zikr', 1080, false]], 'moved to Tuesday at 6 pm, no colour copy');
    assert.equal(r.dayMapping.Wednesday, 'tw', 'Wednesday untouched');
    assert.equal(r.templates.find((t: any) => t.id === r.dayMapping.Monday).blocks.length, 1);
    s = run('delete_myday_block', s, { blockName: 'boxing', day: 'Monday' }).state;
    assert.equal(s.routines[0].templates.find((t: any) => t.id === s.routines[0].dayMapping.Monday).blocks.length, 0);
    s = run('create_template', s, { name: 'Friday' }).state;
    assert.equal(run('create_template', s, { name: 'friday' }).result.deduped, true);
    s = run('map_template_to_day', s, { day: 5, templateName: 'Friday' }).state;
    const fri = s.routines[0].templates.find((t: any) => t.name === 'Friday');
    assert.equal(s.routines[0].dayMapping.Friday, fri.id, 'day 5 is Friday');
    s = run('edit_template', s, { templateId: fri.id, name: "Jumu'ah" }).state;
    s = run('delete_template', s, { name: "Jumu'ah" }).state;
    assert.equal(s.routines[0].dayMapping.Friday, s.routines[0].templates[0].id, 'its days move to the first remaining template');
    assert.throws(() => run('map_template_to_day', s, { day: 'Funday', templateId: 'tw' }), /Invalid day/);
    const dflt = run('schedule_myday_block', s, { name: 'Zikr', startTime: '6:00' }).result.block;
    assert.equal(dflt.duration, 10, "no length given: the habit's own (review note 5)");
    // no day given: the template on this device's screen, else today's (the file's activeTemplateId is only a default)
    {
        let v: any = createDefaultState();
        v.routines[0].habits = [{ id: 'hz', name: 'Zikr', duration: 10 }];
        v.routines[0].templates = [{ id: 'ta', name: 'A', blocks: [] }, { id: 'tb', name: 'B', blocks: [] }, { id: 'tc', name: 'C', blocks: [] }];
        v.routines[0].dayMapping = { ...Object.fromEntries(days.map((d) => [d, 'ta'])), Friday: 'tb' };
        v.routines[0].activeTemplateId = 'ta';
        const rid = v.routines[0].id;
        const onTpl = (o: any) => o.state.routines[0].templates.find((t: any) => t.blocks.length).id;
        assert.equal(onTpl(sharedTools.schedule_myday_block(v, { name: 'Zikr', startTime: '6:00' }, { today: '2026-12-11' })), 'tb', "today's template (a Friday)");
        assert.equal(onTpl(sharedTools.schedule_myday_block(v, { name: 'Zikr', startTime: '6:00' }, { today: '2026-12-11', viewTemplateOf: (id) => (id === rid ? 'tc' : undefined) })), 'tc', 'the template on screen wins');
    }
}
ok('schedule: block only on its day (shared template copied), dedupe, overlap note, move across days, delete on one day, templates');

// ---------- wallet: one rule for the app and read_state (D144) ----------
{
    const { getAllWalletGoals, visibleWalletGoals, walletTotal } = await import('../src/utils.ts');
    const { publicState } = await import('../src/utils/publicState.ts');
    const s: any = createDefaultState();
    const other = { ...s.routines[0], id: 'r2', name: 'Other', routineGoals: [{ id: 'gym', name: 'Gym membership', cost: 15000, isPublic: true }] };
    s.routines[0].routineGoals = [{ id: 'rg', name: 'Course', cost: 2000, isPublic: true }, { id: 'rd', name: 'Done one', cost: 999, completed: true }];
    s.routines.push(other);
    s.goals.life = [{ id: 'l', name: 'Hajj', cost: 300000 }, { id: 'l0', name: 'No cost' }, { id: 'lz', name: 'Zero', cost: 0 }];
    s.goals.money = [{ id: 'm', name: 'Laptop', cost: 80000, isPublic: true }, { id: 'mc', name: 'Old', cost: 5, isCompleted: true }];
    const active = s.routines.find((r: any) => r.id === s.activeRoutineId) ?? s.routines[0];
    const goals = getAllWalletGoals(s.goals.life, active.routineGoals, s.goals.money);
    assert.deepEqual(goals.map((g) => g.id), ['l', 'm', 'rg', 'rd', 'mc'], 'costed only, by cost; the other routine\'s gym goal is not owed here');
    assert.equal(walletTotal(goals), 300000 + 80000 + 2000, 'completed goals (completed or isCompleted) are excluded');
    assert.equal(walletTotal(goals, true), 82000, 'Public Mode: public goals only');
    assert.deepEqual(visibleWalletGoals(goals, true).map((g) => g.id), ['m', 'rg']);
    assert.equal(run('read_state', s).result.walletTotalRemaining, walletTotal(goals), 'read_state gives the app\'s number');
    assert.equal(run('read_state', publicState(s)).result.walletTotalRemaining, walletTotal(goals, true), 'and the app\'s Public Mode number');
    s.activeRoutineId = 'r2';
    assert.equal(run('read_state', s).result.walletTotalRemaining, 300000 + 80000 + 15000, 'switching routine swaps the routine goals (his gym example)');
    ok('wallet: open costed life + money + the active routine\'s routine goals; Public Mode; read_state == app (D144)');
}

// ---------- reads and the habit engine ----------
{
    let s: any = createDefaultState();
    s.routines[0].start = '2026-12-05';
    s.routines[0].habits = [{ id: 'hb', name: 'Boxing', duration: 30 }, { id: 'hz', name: 'Zikr', duration: 10, carryOver: false }];
    s.counters = [{ id: 'c', name: 'Boxing', targetCount: 30, todayCount: 0, lastActiveDate: '2026-12-07', backlog: 0 }];
    const lag = run('read_lagging', s, { scope: 'all_lagging' }).result;
    assert.deepEqual(lag.allLaggingDays.map((x: any) => `${x.date} ${x.habitName}`), ['2026-12-05 Boxing', '2026-12-06 Boxing', '2026-12-07 Boxing', '2026-12-07 Zikr'], 'past days only for habits that carry over');
    let out = run('log_partial_progress', s, { habitName: 'boxing', progressAmount: 20 });
    s = out.state;
    assert.deepEqual([out.result.remaining, out.result.completed, s.counters[0].todayCount], [10, false, 0], 'progress only: a counter never moves by a name match (his rule 2026-12-07)');
    out = run('auto_fill_habit', s, { habitName: 'Boxing', durationMinutes: 45 });
    s = out.state;
    assert.deepEqual(out.result.filled.map((f: any) => [f.date, f.minutesFilled, f.completed]), [['2026-12-05', 30, true], ['2026-12-06', 15, false]], 'oldest days first');
    assert.equal(run('read_lagging', s).result.oldestLag.date, '2026-12-06');
    assert.equal(run('read_state', s).result.walletTotalRemaining, 0);
    const sched = run('read_schedule', s, { day: 'mon' }).result;
    assert.deepEqual(Object.keys(sched.scheduleByDay), ['Monday']);
    assert.throws(() => run('read_schedule', s, { day: 'Funday' }), /Invalid day/);
}
ok('engine: lagging (due days, carry-over), partial progress (+counter), auto-fill oldest first; read_state, read_schedule');

// ---------- journal tools (JSON store) and the daily summary ----------
{
    const { journalTools, jsonJournalStore } = await import('../src/tools/journal.ts');
    let s: any = createDefaultState();
    s.routines[0].name = 'Trains';
    s.routines[0].habits = [{ id: 'hj', name: 'Journal', duration: 10 }];
    s.routines[0].journalHabitId = 'hj';
    const env = { store: jsonJournalStore(() => s, (x) => { s = x; }), get: () => s };
    const out = await journalTools.add_journal_entry(env, { text: 'Boxing felt heavy' }, ctx);
    s = out.state;
    assert.equal(s.routines[0].dailyLogs['2026-12-07'].hj, true, 'adding an entry ticks the journal habit');
    assert.match(s.plans.lifePlans[0].content, /Boxing felt heavy/, 'the entry is kept (the tick did not overwrite the append)');
    const read = (await journalTools.read_journal(env, {}, ctx)).result as any;
    assert.equal(read.entries.length, 1);
    const gist = (await journalTools.read_daily_gist(env, {}, ctx)).result as any;
    assert.equal(gist.journal.today.length, 1, "the gist shows today's entry");
    await assert.rejects(journalTools.add_journal_entry(env, { text: ' ' }, ctx), /text is required/);
    s.quotes = [{ id: 'q', text: 'Keep going' }];
    const sum = run('get_daily_summary', s).result;
    assert.deepEqual([sum.habits.completedCount, sum.quote], [1, '"Keep going" - Anonymous']);
}
ok('journal: add (appends + ticks the journal habit), read, gist shows today; daily summary');

// ---------- D107: life and routine counters ----------
{
    const { rolloverScoped, counterActiveOn, counterPeriodActive, counterShowsOn } = await import('../src/utils/counterScope.ts');
    const { gistCounterIds } = await import('../src/utils/dailyGist.ts');
    let s: any = createDefaultState();
    const r = s.routines[0];
    Object.assign(r, { id: 'trains', name: 'Trains', start: '2026-12-01', end: '2026-12-31',
        templates: [{ id: 'tSun', name: 'Sunday', blocks: [] }, { id: 'tFri', name: 'Jumuah', blocks: [] }],
        dayMapping: { Sunday: 'tSun', Monday: 'tSun', Tuesday: 'tSun', Wednesday: 'tSun', Thursday: 'tSun', Friday: 'tFri', Saturday: 'tSun' } });
    s.routines.push({ id: 'other', name: 'Other', templates: [{ id: 'tO', name: 'O', blocks: [] }], habits: [] });

    // the MCP: scope by names; unknown names refused; a life counter cannot take templates
    s = run('add_counter', s, { name: 'Kahf', targetCount: 1, routines: ['Trains'], templates: ['Jumuah'] }).state;
    const kahf = s.counters.find((c: any) => c.name === 'Kahf');
    assert.deepEqual([kahf.routineIds, kahf.templateIds, kahf.isPublic], [['trains'], ['tFri'], false]);
    assert.throws(() => run('add_counter', s, { name: 'X', routines: ['Nope'] }), /Routine 'Nope' not found/);
    assert.throws(() => run('add_counter', s, { name: 'Y', routines: ['Trains'], templates: ['Nope'] }), /Template 'Nope' not found/);
    assert.throws(() => run('add_counter', s, { name: 'Z', templates: ['Jumuah'] }), /life counter/);
    s = run('add_counter', s, { name: 'Walk', targetCount: 10 }).state;
    assert.equal(s.counters.find((c: any) => c.name === 'Walk').routineIds, undefined, 'a life counter by default');

    // active days: inside the routine's dates, on its chosen templates
    assert.equal(counterActiveOn(kahf, s.routines, '2026-12-11'), true, 'a Friday in Trains');
    assert.equal(counterActiveOn(kahf, s.routines, '2026-12-10'), false, 'a Thursday');
    assert.equal(counterActiveOn(kahf, s.routines, '2027-01-01'), false, 'a Friday after Trains ends');

    // rollover adds the target only on active days (Thu 10 -> Sun 13: only Fri 11 counts); a life counter every day
    const at = (c: any) => ({ ...c, lastActiveDate: '2026-12-10', todayCount: 0, backlog: 0 });
    assert.deepEqual([rolloverScoped(at(kahf), '2026-12-13', s.routines).backlog, rolloverScoped(at(kahf), '2026-12-13', s.routines).pastDaysCount], [1, 1]);
    assert.equal(rolloverScoped(at(s.counters.find((c: any) => c.name === 'Walk')), '2026-12-13', s.routines).backlog, 30);
    // a count on an off day is an extra: it lowers what is owed, adds no target
    assert.equal(rolloverScoped({ ...at(kahf), todayCount: 1 }, '2026-12-11', s.routines).backlog, -1);
    // weekly: a week counts when any of its days is active; weeks outside the routine add nothing
    const weekly = { ...kahf, cadence: 'weekly', templateIds: undefined, startDate: undefined, targetCount: 50, lastActiveDate: '2026-11-22', backlog: 0, todayCount: 0 };
    assert.equal(rolloverScoped(weekly, '2026-12-06', s.routines).backlog, 50, 'week of Nov 29 (holds Dec 1) counts, Nov 22 does not');
    assert.equal(counterPeriodActive(weekly, s.routines, '2027-01-08'), false);

    // shows: only in its routine, on its templates (else the Other templates fold); the Gist follows
    assert.equal(counterShowsOn(kahf, r, '2026-12-11'), true);
    assert.equal(counterShowsOn(kahf, r, '2026-12-10'), false, 'Thursday: in the fold');
    assert.equal(counterShowsOn(kahf, s.routines[1], '2026-12-11'), false, 'another routine: hidden');
    const daily = s.counters.filter((c: any) => c.cadence === 'daily');
    assert.deepEqual(gistCounterIds(r, daily, '2026-12-10'), [s.counters.find((c: any) => c.name === 'Walk').id], 'Thursday Gist: Walk only');
    assert.deepEqual(gistCounterIds({ ...r, gistCounterIds: [kahf.id] }, daily, '2026-12-10'), [], 'a pinned counter off its day hides; no fallback to the daily ones');

    // edit: to life clears templates; read_counters shows the scope
    s = run('edit_counter', s, { name: 'Kahf', isPublic: true, routines: ['life'] }).state;
    const k2 = s.counters.find((c: any) => c.name === 'Kahf');
    assert.deepEqual([k2.routineIds, k2.templateIds, k2.isPublic], [undefined, undefined, true]);
    s = run('edit_counter', s, { name: 'Kahf', routines: ['Trains'], templates: ['Jumuah'] }).state;
    const view = run('read_counters', s).result.counters.find((c: any) => c.name === 'Kahf');
    assert.deepEqual([view.routines, view.templates, view.isPublic], [['Trains'], ['Jumuah'], true]);
}
ok('D107 life + routine counters: scope by name, active days, rollover, weekly, fold, Gist, edit, read');
{
    // review fixes 2026-12-09: Gist skips a routine counter outside its routine's dates; deleting a routine keeps its counters
    const { gistCounterIds } = await import('../src/utils/dailyGist.ts');
    let s: any = createDefaultState();
    Object.assign(s.routines[0], { id: 'r1', name: 'Old', start: '2026-12-01', end: '2026-12-05', templates: [{ id: 't1', name: 'T', blocks: [] }] });
    s.routines.push({ id: 'r2', name: 'New', templates: [], habits: [] });
    s = run('add_counter', s, { name: 'Daily', routines: ['Old'], templates: ['T'], startDate: '2026-12-01' }).state;
    assert.deepEqual(gistCounterIds(s.routines[0], s.counters, '2026-12-07'), [], 'past the routine end: no target, not in the Gist');
    assert.equal(gistCounterIds(s.routines[0], s.counters, '2026-12-03').length, 1);
    s = run('archive_routine', s, { routineId: 'r1' }).state;
    s = run('delete_routine', s, { routineId: 'r1' }).state;
    const c = s.counters.find((x: any) => x.name === 'Daily');
    assert.deepEqual([c.routineIds, c.templateIds], [undefined, undefined], 'a counter left with no routine becomes a life counter');

    // a habit planned in several blocks: ticking blocks one by one never clears the day's steps; the last one ticks the habit
    s = createDefaultState();
    s.routines[0].habits = [{ id: 'h', name: 'Isha', desc: '1. [ ] Fard\n2. [ ] Durood' }];
    s = run('toggle_habit_step', s, { habitId: 'h', date: '2026-12-07', step: 1 }).state;
    s = run('toggle_habit_log', s, { habitId: 'h', date: '2026-12-07', completed: false, instances: { a: true, b: false } }).state;
    assert.deepEqual(s.routines[0].descChecks['2026-12-07'].h, ['Fard'], 'one block ticked: the step stays');
    s = run('toggle_habit_log', s, { habitId: 'h', date: '2026-12-07', completed: true, instances: { a: true, b: true } }).state;
    assert.deepEqual([s.routines[0].dailyLogs['2026-12-07'].h, s.routines[0].dailyLogs['2026-12-07'].b, s.routines[0].descChecks['2026-12-07'].h.length], [true, true, 2]);
}
ok('review fixes: Gist respects routine dates, delete_routine keeps counters, multi-block ticks keep steps');
{
    // second review 2026-12-09
    const { counterActiveOn } = await import('../src/utils/counterScope.ts');
    const { buildDailyGist } = await import('../src/utils/dailyGist.ts');
    let s: any = createDefaultState();
    Object.assign(s.routines[0], { id: 'r1', name: 'R', start: '2026-12-01', archivedAt: '2026-12-05', habits: [
        { id: 'h', name: 'Walk', desc: '1. [ ] 3\n2. [ ] +100 @Walk', isPublic: true }, { id: 'p', name: 'Secret' }] });
    assert.equal(counterActiveOn({ routineIds: ['r1'] }, s.routines, '2026-12-04'), true);
    assert.equal(counterActiveOn({ routineIds: ['r1'] }, s.routines, '2026-12-06'), false, 'archived: no more targets');
    s = run('add_counter', s, { name: 'Walk', targetCount: 1000, isPublic: true }).state;
    // a step whose text is a number matches by text first
    s = run('toggle_habit_step', s, { habitId: 'h', step: '3' }).state;
    assert.deepEqual(s.routines[0].descChecks['2026-12-07'].h, ['3']);
    // a repeated tick never adds twice
    s = run('toggle_habit_log', s, { habitId: 'h', completed: true }).state;
    s = run('toggle_habit_log', s, { habitId: 'h', completed: true }).state;
    assert.equal(s.counters[0].todayCount, 100, 'added once');
    // a future day moves what is owed, so its later untick lands in the same place
    s = run('toggle_habit_log', s, { habitId: 'h', date: '2026-12-09', completed: true }).state;
    assert.deepEqual([s.counters[0].todayCount, s.counters[0].backlog], [100, -100]);
    // Public Mode: the Gist (and so the island) holds only public items
    s.tasks.quick = [{ id: 't1', name: 'pub', completed: false, isPublic: true }, { id: 't2', name: 'priv', completed: false }];
    const g = buildDailyGist({ routine: s.routines[0], tasks: s.tasks.quick, counters: [...s.counters, { ...s.counters[0], id: 'x', isPublic: false }], publicOnly: true }, '2026-12-07');
    assert.deepEqual([g.habits.map((h: any) => h.id), g.tasks.map((t: any) => t.id)], [['h'], ['t1']]);
}
ok('second review: archived routines stop targets, step text before number, no double tick, future days owed, Public Gist');

console.log(`\nverify-tools: ${passedCount()} checks passed`);

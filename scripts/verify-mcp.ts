// MCP server checks (backlog item 1). Run: npx tsx scripts/verify-mcp.ts
// Never touches the real planner: every write goes to a fresh temp file, and the real file's hash is checked before/after.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { addDays, todayYmd } from '../src/utils/localDate.ts';

// From this file, not the cwd: run from another folder, the guard hashed a missing file and proved nothing.
const REAL = fileURLToPath(new URL('../data/routine.json', import.meta.url));
const hashOf = (p: string) => (fs.existsSync(p) ? crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex') : 'missing');
const realBefore = hashOf(REAL);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wcd-mcp-'));
const statePath = path.join(tmp, 'routine.json');
process.env.WHATCHADOIN_STATE_PATH = statePath;
process.env.WHATCHADOIN_SYNC = 'off';

const today = todayYmd();
const daysAgo = (n: number) => addDays(today, -n);

const fixture = {
    version: 1, updatedAt: new Date(0).toISOString(), revision: 5, activeRoutineId: 'r1',
    routines: [{
        id: 'r1', name: 'Test Routine', start: daysAgo(2), end: '',
        routineGoals: [{ id: 'rg1', name: 'Fitness', color: '#ff0000', completed: false }],
        habits: [
            { id: 'h1', name: 'Pushups', duration: 10, time: '10m' },
            { id: 'h2', name: 'Read Quran', duration: 20, time: '20m' }
        ],
        templates: [
            { id: 't1', name: 'Weekday', blocks: [{ id: 'b1', name: 'Pushups', startTime: 420, duration: 10, color: '#111111' }] },
            { id: 't2', name: 'Weekend', blocks: [] }
        ],
        activeTemplateId: 't1',
        dayMapping: { 0: 't2', 1: 't1', 2: 't1', 3: 't1', 4: 't1', 5: 't1', 6: 't2' }, // numeric (app default shape)
        habitBundles: [{ id: 'bun1', name: 'Morning Stack', items: [
            { id: 'i1', habitId: 'h1', name: 'Pushups', duration: 10 },
            { id: 'i2', habitId: 'h2', name: 'Read Quran', duration: 20 }
        ] }],
        dailyLogs: {}, habitProgress: {}, timeLogs: {}
    }],
    plans: { byRoutine: {}, foldersByRoutine: {}, lifePlans: [], lifeFolders: [] },
    goals: { life: [{ id: 'lg1', name: 'Hajj', color: '#00ff00', completed: false }], money: [] },
    tasks: { quick: [] },
    counters: [{ id: 'c1', name: 'Zikr', cadence: 'daily', targetCount: 10, todayCount: 4, backlog: 0, lastActiveDate: daysAgo(3), createdAt: 1 }],
    milestones: {}, coins: { entries: [], targets: {} }, quotes: [],
    settings: { currency: 'USD', aiConfig: { activeProfileId: 'p1', apiKey: 'sk-top', profiles: [{ id: 'p1', name: 'x', provider: 'gemini', apiKey: 'sk-secret' }] } }
};
fs.writeFileSync(statePath, JSON.stringify(fixture, null, 2));

const { handlers } = await import('../mcp-server/handlers.ts');
const { getGoalColor } = await import('../src/utils.ts');
const { store, STATE_FILE_PATH, resolveStatePath, vaultStateRelative, assertStatePayload, normalizeLoadedState } = await import('../mcp-server/store.ts');
const { normalizeDayName } = await import('../src/utils/time.ts');
assert.equal(STATE_FILE_PATH, statePath, 'store must use the temp state file');

const disk = () => JSON.parse(fs.readFileSync(statePath, 'utf-8'));
{ // forward-compatible: a file saved under the future 'memos' key loads (and saves back as 'plans' until the rename)
    const { plans: _p, ...rest } = fixture;
    const future = { ...rest, memos: { byRoutine: { r1: [{ id: 'n1', name: 'Routine memo' }] }, foldersByRoutine: {}, lifeMemos: [{ id: 'n2', name: 'Life memo' }], lifeFolders: [] } };
    const loaded: any = normalizeLoadedState(future);
    assert.equal(loaded.plans.byRoutine.r1[0].name, 'Routine memo');
    assert.equal(loaded.plans.lifePlans[0].name, 'Life memo');
    assert.equal(loaded.goals.life[0].name, 'Hajj', "a 'memos' file is read as nested, never as the flat legacy schema");
}
const r1 = () => normalizeLoadedState(disk()).routines[0] as any; // as the app sees it (blocks filled from habits)
const call = (name: string, args: any = {}) => handlers[name]!(args);
let n = 0;
const ok = (label: string) => { n++; console.log(`   ok  ${label}`); };

// ---- 1. toggle_habit_bundle ----
let res = await call('toggle_habit_bundle', { name: 'morning stack' });
assert.equal(res.completed, true);
assert.deepEqual(r1().dailyLogs[today], { h1: true, h2: true });
res = await call('toggle_habit_bundle', { bundleId: 'bun1' });
assert.equal(res.completed, false, 'second call without `completed` inverts');
assert.deepEqual(r1().dailyLogs[today], { h1: false, h2: false });
await call('toggle_habit_bundle', { bundleId: 'bun1', completed: true, date: '2026-01-01' });
assert.deepEqual(r1().dailyLogs['2026-01-01'], { h1: true, h2: true });
ok('1 toggle_habit_bundle completes/inverts every items[].habitId');

// ---- 1b. D150: an MCP tick saves its time in the file; read tools report it; an untick removes it ----
{
    const t0 = Date.now();
    await call('toggle_habit_log', { habitId: 'h1', completed: true });
    const stamped = disk().routines[0].doneAt?.[today]?.h1;
    assert.ok(stamped && Date.parse(stamped) >= t0 - 1000 && Date.parse(stamped) <= Date.now(), 'doneAt written to the file with the tick time');
    const st = await call('read_state', {});
    assert.equal(st.habits.find((x: any) => x.id === 'h1').doneAt.iso, stamped, 'read_state reports it');
    assert.match(st.habits.find((x: any) => x.id === 'h1').doneAt.time, /^\d{2}:\d{2}$/);
    const g = await call('read_daily_gist', {});
    const gh = g.habits.find((x: any) => x.id === 'h1');
    assert.equal(gh?.doneAt?.iso, stamped, 'read_daily_gist reports it');
    assert.equal((await call('get_daily_summary', {})).habits.doneOrder[0].iso, stamped);
    await call('toggle_habit_log', { habitId: 'h1', completed: false });
    assert.equal(disk().routines[0].doneAt?.[today]?.h1, undefined, 'untick removes it from the file');
}
ok('1b D150 toggle_habit_log saves doneAt in the file; read_state, read_daily_gist and get_daily_summary report it; untick removes it');

// ---- 2. add_habit goal links ----
res = await call('add_habit', { name: 'Run', duration: '30m', linkedRoutineGoalId: 'rg1', linkedLifeGoalId: 'lg1' });
let h = r1().habits.find((x: any) => x.name === 'Run');
assert.deepEqual([h.routineGoalId, h.routineGoalIds, h.lifeGoalIds, h.moneyGoalIds], ['rg1', ['rg1'], ['lg1'], []]);
assert.equal(disk().routines[0].habits.find((x: any) => x.name === 'Run').moneyGoalIds, undefined, 'empty links are not written to the file (the loader restores [])');
assert.equal(h.color, '', 'Auto (his pick 2026-12-07): no copied colour, it follows the goal');
assert.equal(getGoalColor(h, r1().routineGoals, [])[0], '#ff0000', 'shown in the linked goal colour');
assert.equal(h.duration, 30);
await call('add_habit', { name: 'Walk', lifeGoalIds: ['lg1'], routineGoalIds: ['rg1'] });
h = r1().habits.find((x: any) => x.name === 'Walk');
assert.deepEqual([h.routineGoalIds, h.lifeGoalIds], [['rg1'], ['lg1']]);
await call('edit_habit', { name: 'walk', linkedMoneyGoalId: 'mg-x' });
h = r1().habits.find((x: any) => x.name === 'Walk');
assert.deepEqual([h.routineGoalIds, h.moneyGoalIds], [[], ['mg-x']], 'edit_habit replaces links when any link field is given');
ok('2 add_habit/edit_habit persist goal links in routineGoalId + routineGoalIds/lifeGoalIds/moneyGoalIds');

// ---- 3. idempotency ----
const before = disk().revision;
res = await call('add_habit', { name: '  run ' });
assert.equal(res.deduped, true); assert.equal(disk().revision, before, 'a deduped add writes nothing');
assert.equal(r1().habits.filter((x: any) => x.name === 'Run').length, 1);

await call('add_quick_task', { name: 'Buy dates' });
res = await call('add_quick_task', { name: 'buy  DATES' });
assert.equal(res.deduped, true);
assert.equal(disk().tasks.quick.length, 1);
await call('toggle_quick_task', { name: 'buy dates', completed: true });
res = await call('add_quick_task', { name: 'Buy dates' });
assert.ok(!res.deduped, 'a completed task does not block re-adding the same task');
assert.equal(disk().tasks.quick.length, 2);
res = await call('add_quick_task', { name: 'Call mum', clientId: 'task-42' });
assert.equal(res.task.id, 'task-42');
res = await call('add_quick_task', { name: 'Call mum (edited title)', clientId: 'task-42' });
assert.equal(res.deduped, true, 'same clientId returns the existing item');
res = await call('add_quick_task', { name: 'Call mum', allowDuplicate: true });
assert.ok(!res.deduped);
assert.equal(disk().tasks.quick.filter((t: any) => t.name === 'Call mum').length, 2);

for (const [tool, args] of [
    ['add_life_goal', { name: 'Umrah' }],
    ['add_routine_goal', { name: 'Mobility' }],
    ['add_money_goal', { name: 'Laptop', cost: 1000 }],
    ['add_counter', { name: 'Pages', targetCount: 20 }],
    ['create_memo', { name: 'Q1 memo', content: 'x' }],
    ['add_quote', { text: 'Be of benefit.' }],
    ['add_quote', { text: 'Patience is light.', collection: 'Life' }],
    ['set_quote_collection', { name: 'Motivation', color: '#00BFFF' }],
    ['add_coins_entry', { year: 2026, month: 11, amount: 50, source: 'Gig' }],
    ['add_timelog', { startTime: '09:00', endTime: '09:45', desc: 'deep work' }],
    ['set_milestone', { date: '2026-12-01', name: 'Launch' }],
    ['create_template', { name: 'Ramadan' }],
    ['create_routine', { name: 'Test Routine' }],
    ['schedule_myday_block', { name: 'Pushups', startTime: 420, duration: 10, templateId: 't1' }]
] as const) {
    const first = await call(tool, args);
    const second = await call(tool, args);
    assert.equal(second.deduped, true, `${tool}: repeat call must be deduped (first: ${JSON.stringify(first).slice(0, 120)})`);
}
const d = disk();
assert.equal(d.goals.life.filter((g: any) => g.name === 'Umrah').length, 1);
assert.equal(d.counters.filter((c: any) => c.name === 'Pages').length, 1);
assert.equal(d.coins.entries.length, 1);
assert.equal(d.milestones['2026-12-01'], '**Launch**');
assert.equal(d.routines.length, 1);
assert.equal(d.routines[0].templates.find((t: any) => t.id === 't1').blocks.length, 1);
assert.deepEqual(d.quoteCollections.map((c: any) => c.name), ['Life', 'Motivation'], 'a named collection is created once');
// quotes over the MCP: same tools, same file (D134)
res = await call('add_quote', { text: 'Start small.', collection: 'motivation', author: 'Anon' });
assert.equal(res.quote.collection, 'Motivation', 'any case finds the collection');
assert.equal((await call('read_quotes', { collection: 'Life' })).totalQuotes, 1);
assert.equal((await call('quote_of_the_day', { collection: 'Motivation' })).quote.text, 'Start small.');
await call('delete_quote_collection', { collection: 'Motivation' });
assert.deepEqual([disk().quoteCollections.length, disk().quotes.find((q: any) => q.text === 'Start small.').collectionId], [1, undefined], 'its quote moved to Unsorted');
ok('3 add_*/create_* are idempotent (normalized name per scope, clientId, allowDuplicate); quotes and collections over the MCP');

// ---- 4. field names follow the app ----
res = await call('add_quick_task', { text: 'Alias task' });
const aliasTask = disk().tasks.quick.find((t: any) => t.id === res.task.id);
assert.equal(aliasTask.name, 'Alias task'); assert.ok(!('text' in aliasTask));
assert.equal(typeof aliasTask.createdAt, 'string');
assert.equal(disk().tasks.quick[0].id, res.task.id, 'new tasks go first, like the app');
const lg = disk().goals.life.find((g: any) => g.name === 'Umrah');
assert.ok(!('text' in lg) && lg.type === 'life' && typeof lg.createdAt === 'string');
const pages = disk().counters.find((c: any) => c.name === 'Pages');
assert.equal(pages.targetCount, 20); assert.ok(!('target' in pages));
await call('add_counter', { name: 'Steps', target: 5000 });
assert.equal(disk().counters.find((c: any) => c.name === 'Steps').targetCount, 5000, '`target` accepted as an alias');
const coin = disk().coins.entries[0];
assert.deepEqual([coin.year, coin.month, coin.amount, coin.source], [2026, 11, 50, 'Gig']);
await call('add_coins_entry', { date: '2026-10-15', amount: 7, source: 'Tip' });
assert.deepEqual([disk().coins.entries[1].year, disk().coins.entries[1].month], [2026, 10]);
await call('set_milestone', { date: '2026-12-01', text: 'Ship v1', tag: 'BIZ' });
assert.equal(disk().milestones['2026-12-01'], '**Launch**\n\n**@BIZ** - **Ship v1**');
res = await call('toggle_habit_log', { name: 'pushups', date: '2026-02-02', completed: true });
assert.equal(r1().dailyLogs['2026-02-02'].h1, true);
await call('toggle_habit_log', { habitName: 'Read Quran', date: '2026-02-02' });
assert.equal(r1().dailyLogs['2026-02-02'].h2, true, '`habitName` alias still works');
await call('edit_template', { templateId: 't2', name: 'Weekend v2' });
assert.equal(r1().templates.find((t: any) => t.id === 't2').name, 'Weekend v2');
await call('edit_template', { name: 'weekend v2', newName: 'Weekend' });
assert.equal(r1().templates.find((t: any) => t.id === 't2').name, 'Weekend');
const tl = disk().timeLogs[0];
assert.equal(tl.start, '09:00'); assert.equal(tl.end, '09:45'); assert.equal(tl.note, 'deep work');
await call('delete_timelog', { logId: tl.id });
assert.equal(disk().timeLogs.length, 0);
await call('create_memo', { name: 'Life vision', content: 'y', isLife: true });
assert.equal(disk().plans.lifePlans[0].name, 'Life vision');
assert.equal((await call('read_memos')).totalMemos, 2);
ok('4 MCP writes the app field names (name, targetCount, year/month, items, completedSlotIds) and accepts old names as aliases');

// ---- 5. dayMapping ----
let sched = await call('read_schedule', { day: 'Sunday' });
assert.equal(sched.scheduleByDay.Sunday.templateId, 't2', 'numeric keys are read (0 = Sunday)');
await call('map_template_to_day', { day: 'Saturday', templateId: 't1' });
let dm = r1().dayMapping;
assert.deepEqual(Object.keys(dm).sort(), ['Friday', 'Monday', 'Saturday', 'Sunday', 'Thursday', 'Tuesday', 'Wednesday']);
assert.equal(dm.Saturday, 't1'); assert.equal(dm.Sunday, 't2'); assert.equal(dm.Monday, 't1');
await call('map_template_to_day', { day: 0, templateId: 't1' });
assert.equal(r1().dayMapping.Sunday, 't1', 'numeric day input 0 means Sunday');
await call('map_template_to_day', { day: 'wed', templateName: 'Weekend' });
assert.equal(r1().dayMapping.Wednesday, 't2');
assert.equal(normalizeDayName('6'), 'Saturday'); assert.equal(normalizeDayName('t'), null);
ok('5 dayMapping: reads numeric or name keys, always writes full weekday names, accepts both on input');

// ---- 6. move/delete block use the tool-schema field names ----
await call('move_block', { habitName: 'pushups', toTime: '8am', fromDay: 'Monday', toDay: 'Tuesday' });
dm = r1().dayMapping;
const tue = r1().templates.find((t: any) => t.id === dm.Tuesday);
assert.ok(tue.blocks.some((b: any) => b.name === 'Pushups' && b.startTime === 480));
assert.notEqual(dm.Monday, dm.Tuesday, 'shared template was uncoupled');
const tueCount = () => r1().templates.find((t: any) => t.id === r1().dayMapping.Tuesday).blocks.filter((b: any) => b.name === 'Pushups').length;
const beforeDel = tueCount();
const thuBefore = r1().dayMapping.Thursday;
await call('delete_myday_block', { blockName: 'Pushups', day: 'Tuesday' });
assert.equal(tueCount(), beforeDel - 1);
assert.equal(r1().templates.find((t: any) => t.id === thuBefore).blocks.length, 1, 'other days keep their block');
ok('6 move_block/delete_myday_block accept habitName/toTime/fromDay/toDay and uncouple shared days');

// ---- 7. counters roll over like the app ----
res = await call('update_counter', { name: 'zikr', delta: 1, why: 'after fajr' });
const z = disk().counters.find((c: any) => c.id === 'c1');
assert.deepEqual([z.todayCount, z.backlog, z.lastActiveDate, z.pastDaysCount], [1, 26, today, 3], '(10-4) + 10 + 10 = 26 carried into backlog');
assert.equal(z.todayEvents[0].amount, 1); assert.equal(z.todayEvents[0].why, 'after fajr');
ok('7 update_counter rolls over missed days into backlog and records an audit event');

// ---- 7b. named steps with their own counts + edit_counter ----
res = await call('add_counter', { name: 'Tasbih set', steps: ['SubhanAllah x33', ' Alhamdulillah | 33 ', '', 'Allahu Akbar: 34', 'Dua'] });
let ts = disk().counters.find((c: any) => c.name === 'Tasbih set');
assert.deepEqual(ts.steps, [{ name: 'SubhanAllah', target: 33 }, { name: 'Alhamdulillah', target: 33 }, { name: 'Allahu Akbar', target: 34 }, { name: 'Dua', target: 1 }], 'x / | / : counts parsed, blanks dropped, no count = 1');
assert.equal(ts.targetCount, 101, 'target = sum of step counts');
res = await call('update_counter', { name: 'Tasbih set', delta: 40 });
assert.match(res.message, /Now: Alhamdulillah 7\/33 \(step 2 of 4\)/);
let rc = (await call('read_counters', {})).counters.find((c: any) => c.name === 'Tasbih set');
assert.deepEqual(rc.steps.map((s: any) => s.done), [33, 7, 0, 0], 'per-step counts readable by agents');
res = await call('update_counter', { name: 'Tasbih set', delta: 61 });
assert.match(res.message, /All items done/);
res = await call('edit_counter', { name: 'Tasbih set', newName: 'Tasbih', steps: ['A x10', 'B x10'], notes: 'after salah' });
ts = disk().counters.find((c: any) => c.id === ts.id);
assert.deepEqual([ts.name, ts.steps.length, ts.notes, ts.todayCount], ['Tasbih', 2, 'after salah', 101], 'rename + steps keep today\'s progress');
rc = (await call('read_counters', {})).counters.find((c: any) => c.id === ts.id);
assert.equal(rc.targetCount, 20, 'target follows steps from today');
res = await call('edit_counter', { name: 'Tasbih', steps: [] });
assert.equal(disk().counters.find((c: any) => c.id === ts.id).steps, undefined, 'empty steps removes them');
res = await call('edit_counter', { name: 'zikr', notes: '' });
assert.equal(disk().counters.find((c: any) => c.id === 'c1').notes, undefined, 'empty notes clears');
await assert.rejects(() => call('edit_counter', { name: 'no-such-counter', newName: 'x' }), /not found/);
ok('7b counters take named steps with their own counts (Alhamdulillah 7/33) and edit_counter edits them');

// ---- 7c. umbrella counters: merge, any-order item taps, daily reset, order switch ----
await call('add_counter', { name: 'Pullups', targetCount: 17, clientId: 'pu' });
await call('add_counter', { name: 'Pushups', targetCount: 52, step: 4, clientId: 'ps', notes: 'wide grip' });
await call('update_counter', { counterId: 'pu', delta: 5 });
res = await call('merge_counters', { name: 'Workout', counters: ['pu', 'Pushups'], clientId: 'wo' });
let wo = disk().counters.find((c: any) => c.id === 'wo');
assert.ok(!disk().counters.some((c: any) => c.id === 'pu' || c.id === 'ps'), 'sources removed');
assert.deepEqual(wo.steps, [{ name: 'Pullups', target: 17, done: 5 }, { name: 'Pushups', target: 52, step: 4 }], 'items keep target, tap size and today\'s count');
assert.deepEqual([wo.stepOrder, wo.targetCount, wo.todayCount, wo.backlog], ['any', 69, 5, 0]);
assert.match(wo.notes, /Pushups: wide grip/);
res = await call('update_counter', { name: 'Workout', item: 'pushups', delta: 4 });
wo = disk().counters.find((c: any) => c.id === 'wo');
assert.deepEqual([wo.steps[1].done, wo.todayCount, wo.todayEvents[0].why], [4, 9, 'Pushups'], 'item tap updates the item and the total');
await call('update_counter', { name: 'Workout', item: '1', delta: -10 });
wo = disk().counters.find((c: any) => c.id === 'wo');
assert.deepEqual([wo.steps[0].done, wo.todayCount], [undefined, 4], 'a minus never takes an item below 0');
await assert.rejects(() => call('update_counter', { name: 'Workout', item: 'Squats', delta: 1 }), /not found/);
rc = (await call('read_counters', {})).counters.find((c: any) => c.id === 'wo');
assert.deepEqual([rc.stepOrder, rc.steps.map((x: any) => x.done)], ['any', [0, 4]]);
// next day: items restart at 0 with the total
const st = disk(); const w = st.counters.find((c: any) => c.id === 'wo'); w.lastActiveDate = daysAgo(1); w.startDate = daysAgo(1); fs.writeFileSync(statePath, JSON.stringify(st));
await call('update_counter', { name: 'Workout', item: 'Pullups', delta: 1 });
wo = disk().counters.find((c: any) => c.id === 'wo');
assert.deepEqual([wo.steps[0].done, wo.steps[1].done, wo.todayCount, wo.backlog], [1, undefined, 1, 65], 'rollover clears items; backlog = 69 - 4');
// switch to in order and back keeps today's total
await call('edit_counter', { name: 'Workout', stepOrder: 'in order' });
wo = disk().counters.find((c: any) => c.id === 'wo');
assert.deepEqual([wo.stepOrder, wo.todayCount, wo.steps.every((x: any) => !x.done)], [undefined, 1, true]);
await call('edit_counter', { name: 'Workout', stepOrder: 'any' });
wo = disk().counters.find((c: any) => c.id === 'wo');
assert.deepEqual([wo.steps[0].done, wo.todayCount], [1, 1]);
await assert.rejects(() => call('merge_counters', { name: 'X', counters: ['Workout', 'Zikr'] }), /already have items/);
ok('7c merge_counters clubs counters into an umbrella; items count on their own and restart each day');

// ---- 7d. Daily Gist: edit_habit carryOver, edit_routine gist settings, read_daily_gist, add_journal_entry ----
await call('add_habit', { name: 'Journal', duration: '5m', clientId: 'hj' });
await call('edit_habit', { habitId: 'h2', carryOver: false });
assert.equal(r1().habits.find((x: any) => x.id === 'h2').carryOver, false, 'carryOver:false stored');
await call('edit_habit', { habitId: 'h2', desc: 'unchanged carry' });
assert.equal(r1().habits.find((x: any) => x.id === 'h2').carryOver, false, 'other edits keep carryOver');
await call('edit_routine', { journalHabitId: 'hj', gistCounterIds: ['c1'] });
assert.deepEqual([r1().journalHabitId, r1().gistCounterIds], ['hj', ['c1']]);
await assert.rejects(() => call('edit_routine', { journalHabitId: 'nope' }), /not in routine/);
await assert.rejects(() => call('edit_routine', { gistCounterIds: ['nope'] }), /Unknown counter/);
let gist = await call('read_daily_gist', {});
assert.equal(gist.date, today);
assert.deepEqual(gist.counters.map((c: any) => c.id), ['c1'], 'pinned counters only');
assert.ok(['today', 'target', 'carried', 'quickSteps'].every(k => k in gist.counters[0]));
const carriedIds = gist.carriedOver.map((c: any) => c.habitId);
assert.ok(carriedIds.includes('h1') && !carriedIds.includes('h2'), 'missed days carry over, carryOver:false never does');
assert.ok(['score', 'habits', 'tasks', 'milestones', 'money', 'journal', 'tomorrow'].every(k => k in gist));
assert.ok(!('dispatch' in gist), 'no content dispatch (removed 2026-12-22)');
assert.ok(!('closed' in gist), 'no close-the-day state (removed 2026-12-07)');
res = await call('add_journal_entry', { text: 'tested the gist\nsmall diffs win' });
await assert.rejects(() => call('add_journal_entry', { text: '  ' }), /text is required/);
assert.equal(res.success, true);
const journalMemo = disk().plans.lifePlans.find((m: any) => m.id === `journal-${today.slice(0, 7)}`);
assert.match(journalMemo.name, /^Journal — \w+ \d{4}$/, 'no vault: journal goes into the month life memo');
assert.match(journalMemo.content, new RegExp(`^> \\[!info\\] Raw log\\n> .*\\n\\n### \\w{3} \\d{1,2} \\w{3} · \\d{1,2}:\\d{2} [ap]m · ${r1().name}\\ntested the gist\\nsmall diffs win\\n$`));
assert.equal(r1().journal, undefined, 'no routine.journal store');
await call('add_journal_entry', { text: 'one more' });
assert.equal(disk().plans.lifePlans.find((m: any) => m.id === journalMemo.id).content.match(/^### /gm).length, 2, 'each entry is appended');
assert.equal((await call('read_daily_gist', {})).journal.today.length, 2, 'read_daily_gist returns today\'s entries');
assert.match((await call('read_journal', {})).text, /one more/, 'read_journal returns the month');
{
    const month = today.slice(0, 7);
    const prev = addDays(`${month}-01`, -1).slice(0, 7);
    const j = await call('read_journal', { from: prev, to: month });
    assert.deepEqual(j.notes.map((n: any) => n.month), [month], 'a range reads every month in it; only months with a note are listed');
    assert.deepEqual(j.entries.map((e: any) => e.text), ['tested the gist\nsmall diffs win', 'one more'], 'parsed entries across the range (an empty month adds none)');
    assert.equal(j.entries[0].date, today);
    assert.equal(j.text, undefined, 'raw text only for a one-month read');
    await assert.rejects(() => call('read_journal', { from: month, to: prev }), /before/);
}
{
    // --vault: the entry goes to <vault>/<journalFolder>/<MMM-YY>.md (D145: one note per month by default), started with the entry, then appended.
    const v = fs.mkdtempSync(path.join(os.tmpdir(), 'wcd-jvault-'));
    fs.mkdirSync(path.join(v, '.obsidian/plugins/whatchadoin'), { recursive: true });
    fs.writeFileSync(path.join(v, '.obsidian/plugins/whatchadoin/data.json'), JSON.stringify({ journalFolder: 'raw/whatchadoin' }));
    const argv = process.argv;
    process.argv = [...argv, '--vault', v];
    try {
        await call('add_journal_entry', { text: 'in the vault' });
        await call('add_journal_entry', { text: 'again' });
        const monthName = `${new Date(`${today}T12:00:00`).toLocaleString('en', { month: 'short' })}-${today.slice(2, 4)}`;
        const note = fs.readFileSync(path.join(v, 'raw/whatchadoin', `${monthName}.md`), 'utf8');
        assert.match(note, /^### .*\nin the vault\n\n### .*\nagain\n$/, 'vault note: no template or frontmatter, entries appended');
        assert.equal((await call('read_daily_gist', {})).journal.note, `raw/whatchadoin/${monthName}.md`);
        assert.equal((await call('read_journal', {})).entries.length, 2);
        fs.writeFileSync(path.join(v, '.obsidian/plugins/whatchadoin/data.json'), JSON.stringify({ journalFolder: '../escape' }));
        assert.match((await call('read_journal', {})).note, /^whatchadoin\/journal\//, 'unsafe journal folder falls back to the default');
        fs.writeFileSync(path.join(v, '.obsidian/plugins/whatchadoin/data.json'), JSON.stringify({}));
        fs.mkdirSync(path.join(v, 'whatchadoin_journal'));
        assert.match((await call('read_journal', {})).note, /^whatchadoin_journal\//, 'no setting + the old folder exists: the MCP uses it, as the plugin pins it (D146)');
    } finally { process.argv = argv; }
}
assert.equal(r1().dailyLogs[today].hj, true, 'saving the journal ticks the journal habit');
await call('edit_routine', { gistCounterIds: [] });
assert.equal(r1().gistCounterIds, undefined, 'an empty list goes back to the daily counters');
res = await call('add_habit', { name: 'Late starter', duration: '5m', clientId: 'h-late', startDate: '2026-12-15' });
assert.equal(r1().habits.find((h: any) => h.id === 'h-late').startDate, '2026-12-15', 'add_habit takes startDate');
await call('edit_habit', { habitId: 'h-late', startDate: '2026-12-20' });
assert.equal(r1().habits.find((h: any) => h.id === 'h-late').startDate, '2026-12-20', 'edit_habit changes startDate');
await call('edit_habit', { habitId: 'h-late', startDate: '' });
assert.equal(r1().habits.find((h: any) => h.id === 'h-late').startDate, undefined, 'empty startDate = from the routine start');
await assert.rejects(() => call('edit_habit', { habitId: 'h-late', startDate: '20 Dec' }), /YYYY-MM-DD/);
await call('delete_habit', { habitId: 'h-late' });
ok('7d Daily Gist: carryOver, gist settings, read_daily_gist, add_journal_entry');

// 10. Habits belong to day templates (one rule for list, calendar, gist); bundles stay in sync with templates
{
    const { habitOnTemplate } = await import('../src/utils/dailyGist.ts');
    const { syncBundleBlocks } = await import('../src/utils.ts');
    const mapping = disk().routines[0].dayMapping;
    const r = await call('edit_habit', { habitId: 'h1', days: ['Monday'] });
    assert.deepEqual(r.habit.templateIds, [mapping.Monday], 'days map to the day template');
    const routine = disk().routines[0];
    const other = routine.templates.map((t: any) => t.id).find((id: string) => id !== mapping.Monday);
    assert.equal(habitOnTemplate(r.habit, routine, mapping.Monday), true);
    assert.equal(habitOnTemplate(r.habit, routine, other), false, 'not shown on other templates');
    await assert.rejects(() => call('edit_habit', { habitId: 'h1', days: ['Funday'] }), /not a weekday/);
    assert.deepEqual((await call('edit_habit', { habitId: 'h1', days: ['all'] })).habit.templateIds, ['all']);
    assert.equal((await call('edit_habit', { habitId: 'h1', time: '15' })).habit.time, '15m', 'durations keep a unit');
    const tpl = [{ id: 'tx', name: 'T', blocks: [{ id: 'b', name: 'Stack', startTime: 300, duration: 10, isBundle: true, bundleId: 'bun1',
        subBlocks: [{ id: 's1', habitId: 'h1', name: 'Pushups', duration: 10, startTimeOffset: 0 }] }] }];
    const edited = syncBundleBlocks(tpl as any, 'bun1', { id: 'bun1', name: 'Stack+', items: [
        { id: 'i1', habitId: 'h1', name: 'Pushups', duration: 10 }, { id: 'i2', habitId: 'h2', name: 'Read Quran', duration: 20 }] });
    assert.equal(edited[0]!.blocks[0]!.duration, 30); assert.equal(edited[0]!.blocks[0]!.subBlocks!.length, 2); assert.equal(edited[0]!.blocks[0]!.startTime, 300);
    const removed = syncBundleBlocks(edited, 'bun1', null);
    assert.deepEqual(removed[0]!.blocks.map((b: any) => [b.name, b.startTime, !!b.isBundle]), [['Pushups', 300, false], ['Read Quran', 310, false]]);
    ok('10 habit days → templates; habitOnTemplate agrees; bad weekday refused; units kept; bundle edit/delete keeps templates true');
}

// Memos with --vault are the vault notes the plugin's Memo tab shows (his rule 2026-12-07), never JSON memos
{
    const v = fs.mkdtempSync(path.join(os.tmpdir(), 'wcd-mvault-'));
    fs.mkdirSync(path.join(v, 'notes'));
    fs.writeFileSync(path.join(v, 'notes', 'Duas.md'), '---\ntitle: x\nwhatchadoin-memo:\n  - life\n---\nNight duas');
    fs.writeFileSync(path.join(v, 'notes', 'Plain.md'), '# not a memo');
    const argv = process.argv;
    process.argv = [...argv, '--vault', v];
    try {
        const jsonBefore = JSON.stringify(disk().plans);
        let res = await call('read_memos');
        assert.deepEqual(res.memos.map((m: any) => [m.id, m.content, m.isLife]), [['notes/Duas.md', 'Night duas', true]], 'lists vault memos (body only), skips plain notes');
        res = await call('create_memo', { name: 'Q2: plan', content: 'body', isLife: false });
        const created = fs.readFileSync(path.join(v, 'whatchadoin/memo', 'Q2 plan.md'), 'utf8');
        assert.equal(created, `---\nwhatchadoin-memo: [${JSON.stringify(r1().name)}]\n---\nbody`, 'new memo note in the memo folder (default whatchadoin/memo, D146), scoped to the active routine');
        assert.equal((await call('create_memo', { name: 'q2: PLAN' })).deduped, undefined, 'a life memo is a different place');
        assert.equal((await call('create_memo', { name: 'Q2 plan', isLife: false })).deduped, true, 'same name, same place: one memo');
        await call('create_memo', { name: 'Retry me', clientId: 'abc', isLife: true });
        assert.equal((await call('create_memo', { name: 'Retry me', clientId: 'abc', isLife: true })).deduped, true, 'a retry with the same clientId adds no second note (vault ids are paths)');
        assert.equal(fs.existsSync(path.join(v, 'whatchadoin/memo', 'Retry me 2.md')), false);
        await call('edit_memo', { name: 'Duas', content: 'Morning duas', newName: 'Adhkar' });
        assert.equal(fs.readFileSync(path.join(v, 'notes', 'Adhkar.md'), 'utf8'), '---\ntitle: x\nwhatchadoin-memo:\n  - life\n---\nMorning duas', 'edit keeps the frontmatter byte for byte; rename moves the file');
        res = await call('delete_memo', { name: 'Adhkar' });
        assert.equal(res.unlinkedOnly, true);
        assert.equal(fs.readFileSync(path.join(v, 'notes', 'Adhkar.md'), 'utf8'), '---\ntitle: x\n---\nMorning duas', 'delete only unlinks: the note and its other keys stay');
        await assert.rejects(call('edit_memo', { memoId: 'notes/Plain.md', content: 'x' }), /not found/, 'a plain note is never changed');
        assert.equal(JSON.stringify(disk().plans), jsonBefore, 'no JSON memo written');
    } finally { process.argv = argv; fs.rmSync(v, { recursive: true, force: true }); }
}
ok('14 memos with --vault: read, create, dedupe, edit, rename, unlink on vault notes; plain notes untouched');

// 9. Goal ↔ note links and the vault data path (one source of truth for both)
{
    const g = (await call('add_life_goal', { name: 'Linked Goal', noteLink: 'wiki/goals/Linked.md' })).goal;
    assert.equal(g.noteLink, 'wiki/goals/Linked.md');
    await assert.rejects(() => call('edit_goal', { goalId: g.id, noteLink: '../outside.md' }), /vault-relative/);
    await assert.rejects(() => call('edit_goal', { goalId: g.id, noteLink: 'wiki/goals/Linked.txt' }), /\.md/);
    await call('edit_goal', { goalId: g.id, noteLink: '' });
    assert.equal(disk().goals.life.find((x: any) => x.id === g.id).noteLink, undefined, 'empty noteLink unlinks');
    const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'wcd-vault-'));
    assert.equal(vaultStateRelative(vault), 'whatchadoin/data/routine.json', 'no plugin settings, new install: whatchadoin/data (D149)');
    fs.mkdirSync(path.join(vault, 'data', 'whatchadoin'), { recursive: true });
    fs.writeFileSync(path.join(vault, 'data', 'whatchadoin', 'routine.json'), '{}');
    assert.equal(vaultStateRelative(vault), 'data/whatchadoin/routine.json', 'old install keeps data/whatchadoin (D149)');
    fs.mkdirSync(path.join(vault, '.obsidian', 'plugins', 'whatchadoin'), { recursive: true });
    const cfg = path.join(vault, '.obsidian', 'plugins', 'whatchadoin', 'data.json');
    fs.writeFileSync(cfg, JSON.stringify({ statePath: 'wiki/whatchadoin/routine.json' }));
    assert.equal(vaultStateRelative(vault), 'wiki/whatchadoin/routine.json', 'follows the plugin setting');
    assert.equal(resolveStatePath(['--vault', vault], {}).path, path.join(vault, 'wiki/whatchadoin/routine.json'));
    fs.writeFileSync(cfg, JSON.stringify({ statePath: '../escape.json' }));
    assert.equal(vaultStateRelative(vault), 'data/whatchadoin/routine.json', 'unsafe setting ignored: falls back to the existing old file');
    fs.rmSync(vault, { recursive: true, force: true });
    ok('9 goal noteLink set/validated/unlinked; --vault follows the plugin data-path setting, unsafe paths ignored');
}

// ---- 8. state path, payload guard, key stripping ----
assert.deepEqual(resolveStatePath(['--state', '/a/s.json', '--vault', '/v'], { WHATCHADOIN_STATE_PATH: '/e.json' }), { path: '/a/s.json', source: 'arg:state' });
assert.deepEqual(resolveStatePath(['--vault', '/v'], { WHATCHADOIN_STATE_PATH: '/e.json' }), { path: '/v/whatchadoin/data/routine.json', source: 'arg:vault' });
assert.deepEqual(resolveStatePath(['--vault=/v'], {}), { path: '/v/whatchadoin/data/routine.json', source: 'arg:vault' });
assert.deepEqual(resolveStatePath([], { WHATCHADOIN_STATE_PATH: '/e.json' }), { path: '/e.json', source: 'env' });
assert.equal(resolveStatePath([], {}).source, 'default');
assert.throws(() => resolveStatePath(['--state'], {}), /needs a path/);
assert.throws(() => assertStatePayload({ hello: 1 }), /non-state payload/);
assert.throws(() => assertStatePayload({ ...fixture, routines: [] }), /non-state payload/);
const ai = disk().settings.aiConfig;
assert.equal(ai.apiKey, ''); assert.equal(ai.profiles[0].apiKey, ''); assert.equal(ai.profiles[0].provider, 'gemini');
assert.ok(!fs.readFileSync(statePath, 'utf-8').includes('sk-secret'));
assert.deepEqual(fs.readdirSync(tmp).filter(f => f.endsWith('.tmp')), [], 'no temp files left behind');
assert.ok(disk().revision > 5 && typeof disk().lineage === 'string');
(store as any).state.routines = []; // simulate a broken in-memory state
assert.throws(() => store.save(), /non-state payload/);
ok('8 --state > --vault > env > default; non-state payloads refused; AI keys blanked; atomic writes');

// ---- 9. no stale overwrite (2026-12-07: an old copy was written over newer data three times) ----
store.load();
await call('add_quick_task', { name: 'mine', clientId: 'st-mine' });
{
    // Another writer saves a newer file whose mtime is OLDER (iCloud delivery, restore from backup): it must be reloaded, not overwritten.
    const other = disk(); other.tasks.quick.push({ id: 'st-theirs', name: 'theirs', completed: false }); other.revision += 1; other.updatedAt = new Date(Date.now() + 1000).toISOString();
    fs.writeFileSync(statePath, JSON.stringify(other, null, 2));
    const past = new Date(Date.now() - 3600_000); fs.utimesSync(statePath, past, past);
    await call('add_quick_task', { name: 'after', clientId: 'st-after' });
    assert.deepEqual(['st-mine', 'st-theirs', 'st-after'].map(id => disk().tasks.quick.some((t: any) => t.id === id)), [true, true, true], 'older-mtime file reloaded; nothing lost');
    // Race: the file changes between our read and our save -> refuse, keep the file, drop our stale copy.
    store.getState().tasks.quick.push({ id: 'st-stale', name: 'stale', completed: false } as any);
    const race = disk(); race.tasks.quick.push({ id: 'st-race', name: 'race', completed: false }); race.revision += 1; race.updatedAt = new Date(Date.now() + 2000).toISOString();
    fs.writeFileSync(statePath, JSON.stringify(race, null, 2));
    fs.utimesSync(statePath, past, past); // same old mtime as before: only the stamp check can catch it
    assert.throws(() => store.save(), /changed by another app or device/);
    assert.ok(disk().tasks.quick.some((t: any) => t.id === 'st-race') && !disk().tasks.quick.some((t: any) => t.id === 'st-stale'), 'refused write left the newer file intact');
    await call('add_quick_task', { name: 'retry', clientId: 'st-retry' });
    assert.ok(['st-race', 'st-retry'].every(id => disk().tasks.quick.some((t: any) => t.id === id)), 'retry works on the fresh copy');
}
ok('9 no stale overwrite: older-mtime files reload; a changed file refuses the save');

// Timelog through the MCP: one shared list on disk, habit by name, no auto entries from progress.
{
    const { parseDuration } = await import('../src/utils.ts');
    let r: any = await call('add_timelog', { start: '12:00', end: '12:30', note: 'doomscrolling' });
    assert.equal(r.success, true);
    r = await call('add_timelog', { startTime: '9:00 AM', endTime: '9:20 AM', habit: 'pushups' }); // old field names still work
    assert.equal(r.entry.habitId, 'h1');
    assert.equal(disk().timeLogs.length, 2);
    assert.equal('timeLogs' in r1(), false, 'never per routine');
    await assert.rejects(call('add_timelog', { start: '11:00', end: '10:00' }), /End is before start/);
    r = await call('read_timelogs', { habit: 'Pushups' });
    assert.equal(r.totalMinutes, 20);
    assert.equal(r.habit.plannedMinutes, parseDuration(disk().routines[0].habits.find((h: any) => h.id === 'h1').time), 'planned = the habit time');
    assert.equal(r.habit.enoughData, false, 'quiet until 3 timed sessions');
    const id = disk().timeLogs[0].id;
    await call('edit_timelog', { id, end: '12:45', billable: true, rate: 600, client: 'Acme' });
    assert.equal((await call('read_timelogs', { client: 'acme' })).amount, 450);
    await call('delete_timelog', { id });
    assert.equal(disk().timeLogs.length, 1);
    const before = disk().timeLogs.length;
    await call('log_partial_progress', { habitName: 'Read Quran', progressAmount: 5 });
    assert.equal(disk().timeLogs.length, before, 'progress writes no time entry (habitProgress holds the minutes)');
}
ok('11 timelog tools: shared list on disk, habit by name, guards, billing totals, no auto entries');

// Defaults when the caller does not choose (his rule 2026-12-09, D108): every item starts private.
{
    await call('add_quick_task', { name: 'Default vis task' });
    assert.equal(disk().tasks.quick.find((t: any) => t.name === 'Default vis task').isPublic, false, 'task private');
    await call('add_quick_task', { name: 'Private task', isPublic: false });
    assert.equal(disk().tasks.quick.find((t: any) => t.name === 'Private task').isPublic, false, 'an explicit choice wins');
    await call('add_habit', { name: 'Default vis habit', time: '10m' });
    assert.equal(disk().routines[0].habits.find((h: any) => h.name === 'Default vis habit').isPublic, false, 'habit private');
    await call('add_quick_task', { name: 'Public task', isPublic: true });
    assert.equal(disk().tasks.quick.find((t: any) => t.name === 'Public task').isPublic, true, 'an explicit Public choice wins');
    await call('add_counter', { name: 'Default vis counter' });
    assert.equal(disk().counters.find((c: any) => c.name === 'Default vis counter').isPublic, false, 'counter private');
    await call('set_milestone', { date: '2026-12-25', name: 'Default vis ms' });
    assert.deepEqual(disk().milestonesPublic['2026-12-25'] ?? [], [], 'milestone private');
    await call('add_coins_entry', { year: 2026, month: 10, amount: 7, source: 'Default vis' });
    assert.ok(!disk().coins.entries.find((e: any) => e.source === 'Default vis').isPublic, 'coins private');
    await call('add_timelog', { start: '06:00', end: '06:10' });
    assert.ok(!disk().timeLogs.find((e: any) => e.start === '06:00').isPublic, 'time private');
}
ok('12 new-item defaults: every item private (D108), explicit choice wins');

// Life Areas round trip (Phase 3b): stored as areaId only, shown in the area colour, recolour follows, '' leaves the area
{
    res = await call('set_life_area', { name: 'Fajr', color: '#00bfff', assign: ['Run'] });
    const run = () => disk().routines[0].habits.find((h: any) => h.name === 'Run');
    assert.equal(run().areaId, res.area.id);
    assert.equal(run().color, undefined, 'at rest: areaId only');
    assert.equal(r1().habits.find((h: any) => h.name === 'Run').color, '#00BFFF', 'shown in the area colour');
    await call('set_life_area', { name: 'Fajr', color: '#4361EE' });
    assert.equal(r1().habits.find((h: any) => h.name === 'Run').color, '#4361EE', 'recolouring the area recolours the habit');
    await call('add_habit', { name: 'Morning Dhikr', time: '10m', area: 'fajr' });
    assert.equal(disk().routines[0].habits.find((h: any) => h.name === 'Morning Dhikr').areaId, res.area.id, 'add_habit takes an area');
    await call('add_life_goal', { name: 'Area goal', area: 'Fajr' });
    assert.equal(disk().goals.life.find((g: any) => g.name === 'Area goal').areaId, res.area.id, 'goals take an area');
    const read = await call('read_life_areas');
    assert.deepEqual(read.areas.map((a: any) => [a.name, a.habits, a.goals]), [['Fajr', 2, 1]]);
    await call('edit_habit', { name: 'Run', area: '' });
    assert.deepEqual([run().areaId, run().color], [undefined, undefined], "area '' = Auto: leaves the area, no own colour");
    await call('edit_habit', { name: 'Morning Dhikr', color: '#FF0000' });
    assert.deepEqual([disk().routines[0].habits.find((h: any) => h.name === 'Morning Dhikr').areaId, disk().routines[0].habits.find((h: any) => h.name === 'Morning Dhikr').color], [undefined, '#FF0000'], 'an own colour leaves the area');
    await assert.rejects(call('add_habit', { name: 'X', area: 'Nowhere' }), /No life area "Nowhere"/);
    await call('edit_habit', { name: 'Morning Dhikr', color: '' });
    assert.equal(disk().routines[0].habits.find((h: any) => h.name === 'Morning Dhikr').color, undefined, "color '' = Auto");
    await assert.rejects(call('edit_habit', { name: 'Morning Dhikr', color: 'red' }), /#FFCA3A/, 'colours are #RRGGBB');
}
ok('13 life areas: set/assign/recolour/read; area on add/edit habit + goal; stored as areaId only');

// The MCP runs under plain `node --experimental-strip-types` (package.json "mcp"), not tsx: a value import of a file with an enum,
// or an extensionless import, loads fine here and crashes there. Load it the real way.
{
    const load = `await import('../mcp-server/handlers.ts'); await import('../mcp-server/sync.ts'); console.log('loaded')`;
    const out = execFileSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', load],
        { cwd: fileURLToPath(new URL('.', import.meta.url)), env: { ...process.env, WHATCHADOIN_STATE_PATH: statePath }, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });
    assert.match(out, /loaded/);
}
ok('10 MCP server loads under plain node (its real launch mode)');

fs.rmSync(tmp, { recursive: true, force: true });
assert.equal(hashOf(REAL), realBefore, 'real planner file must be untouched');
console.log(`\nAll ${n} MCP checks passed. Real data file untouched (md5 ${realBefore}).`);

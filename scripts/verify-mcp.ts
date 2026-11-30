// MCP server checks (backlog item 1). Run: npx tsx scripts/verify-mcp.ts
// Never touches the real planner: every write goes to a fresh temp file, and the real file's hash is checked before/after.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REAL = path.resolve('data/routine.json');
const hashOf = (p: string) => (fs.existsSync(p) ? crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex') : 'missing');
const realBefore = hashOf(REAL);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wcd-mcp-'));
const statePath = path.join(tmp, 'routine.json');
process.env.WHATCHADOIN_STATE_PATH = statePath;
process.env.WHATCHADOIN_SYNC = 'off';

const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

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
    settings: { currency: 'USD', aiConfig: { activeProfileId: 'p1', apiKey: 'sk-top', profiles: [{ id: 'p1', name: 'x', provider: 'gemini', apiKey: 'sk-secret' }] } },
    contentDispatch: null
};
fs.writeFileSync(statePath, JSON.stringify(fixture, null, 2));

const { handlers } = await import('../mcp-server/handlers.ts');
const { store, STATE_FILE_PATH, resolveStatePath, assertStatePayload, normalizeDayName } = await import('../mcp-server/store.ts');
assert.equal(STATE_FILE_PATH, statePath, 'store must use the temp state file');

const disk = () => JSON.parse(fs.readFileSync(statePath, 'utf-8'));
const r1 = () => disk().routines[0];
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

// ---- 2. add_habit goal links ----
res = await call('add_habit', { name: 'Run', duration: '30m', linkedRoutineGoalId: 'rg1', linkedLifeGoalId: 'lg1' });
let h = r1().habits.find((x: any) => x.name === 'Run');
assert.deepEqual([h.routineGoalId, h.routineGoalIds, h.lifeGoalIds, h.moneyGoalIds], ['rg1', ['rg1'], ['lg1'], []]);
assert.equal(h.color, '#ff0000', 'colour inherited from the linked routine goal');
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
    ['create_plan', { name: 'Q1 plan', content: 'x' }],
    ['add_quote', { text: 'Be of benefit.' }],
    ['add_coins_entry', { year: 2026, month: 11, amount: 50, source: 'Gig' }],
    ['add_timelog', { startTime: '09:00', endTime: '09:45', desc: 'deep work' }],
    ['set_milestone', { date: '2026-12-01', name: 'Launch' }],
    ['create_template', { name: 'Ramadan' }],
    ['create_routine', { name: 'Test Routine' }],
    ['schedule_myday_block', { name: 'Pushups', startTime: 420, duration: 10, templateId: 't1' }],
    ['add_dispatch_slot', { platformId: 'ig', title: 'Reel 1' }]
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
ok('3 add_*/create_* are idempotent (normalized name per scope, clientId, allowDuplicate)');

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
const tl = r1().timeLogs[today][0];
assert.equal(tl.duration, 45); assert.equal(tl.endTime, '09:45');
await call('delete_timelog', { logId: tl.id });
assert.equal(r1().timeLogs[today].length, 0);
await call('toggle_dispatch_slot', { slotId: 'slotA' });
assert.deepEqual(disk().contentDispatch.days[today].completedSlotIds, ['slotA']);
assert.equal(disk().contentDispatch.days[today].adHocSlots[0].title, 'Reel 1');
await call('create_plan', { name: 'Life vision', content: 'y', isLife: true });
assert.equal(disk().plans.lifePlans[0].name, 'Life vision');
assert.equal((await call('read_plans')).totalPlans, 2);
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

// ---- 8. state path, payload guard, key stripping ----
assert.deepEqual(resolveStatePath(['--state', '/a/s.json', '--vault', '/v'], { WHATCHADOIN_STATE_PATH: '/e.json' }), { path: '/a/s.json', source: 'arg:state' });
assert.deepEqual(resolveStatePath(['--vault', '/v'], { WHATCHADOIN_STATE_PATH: '/e.json' }), { path: '/v/data/whatchadoin/routine.json', source: 'arg:vault' });
assert.deepEqual(resolveStatePath(['--vault=/v'], {}), { path: '/v/data/whatchadoin/routine.json', source: 'arg:vault' });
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

fs.rmSync(tmp, { recursive: true, force: true });
assert.equal(hashOf(REAL), realBefore, 'real planner file must be untouched');
console.log(`\nAll ${n} MCP checks passed. Real data file untouched (md5 ${realBefore}).`);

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
    assert.deepEqual(s.tasks.quick[0], { id: 'id1', name: 'Buy dates', completed: false, isPublic: true, createdAt: '2026-12-07T10:00:00.000Z' }, 'newest first, trimmed, starts public');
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

// ---------- quotes, dispatch, currency ----------
{
    let s: any = createDefaultState();
    s = run('add_quote', s, { text: ' Keep going. ', author: 'Me' }).state;
    assert.equal(run('add_quote', s, { quote: 'keep going.' }).result.deduped, true);
    assert.deepEqual(run('read_quotes', s).result.quotes.map((q: any) => [q.text, q.author]), [['Keep going.', 'Me']]);
    assert.equal(run('delete_quote', s, { text: 'keep' }).state.quotes.length, 0);
    assert.throws(() => run('delete_quote', s, { text: 'nope' }), /not found/);

    s.contentDispatch = { personas: [{ id: 'p', name: 'Me', handle: '@me', platforms: [{ id: 'ig', platform: 'instagram', label: 'IG', weeklySchedule: { 1: [{ id: 'mon1', title: 'Monday reel' }] } }] }], days: {} };
    s = run('add_dispatch_slot', s, { platformId: 'ig', title: 'Extra post', date: '2026-12-07' }).state;
    assert.equal(run('add_dispatch_slot', s, { platform: 'ig', title: 'extra POST', date: '2026-12-07' }).result.deduped, true);
    s = run('toggle_dispatch_slot', s, { slotId: 'mon1', date: '2026-12-07' }).state;
    const day = run('read_dispatch', s, { date: '2026-12-07' }).result;
    assert.deepEqual(day.platforms[0].slots.map((x: any) => [x.title, x.completed]), [['Monday reel', true], ['Extra post', false]], 'template + ad-hoc slots, resolved for the day');
    assert.deepEqual([day.metrics.completed, day.metrics.total], [1, 2]);
    assert.equal(run('toggle_dispatch_slot', s, { slotId: 'mon1', date: '2026-12-07', completed: true }).result.completed, true, 'an explicit state is kept, not flipped');
    s.contentDispatch.days['2026-10-01'] = { completedSlotIds: ['x'], adHocSlots: [] };
    assert.equal(run('toggle_dispatch_slot', s, { slotId: 'mon1' }).state.contentDispatch.days['2026-10-01'], undefined, 'saved like the tab: old days pruned');

    assert.equal(run('set_currency', s, { currency: ' inr ' }).state.settings.currency, 'INR');
    assert.throws(() => run('set_currency', s, { currency: 'rupees' }), /3-letter/);
}
ok('quotes (dedupe, author), dispatch (resolved day, metrics, dedupe, prune), currency');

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
    assert.deepEqual([h.duration, h.time, h.templateIds, h.routineGoalId, h.color, h.isPublic, h.startDate, h.tags], [75, '75m', ['tw'], 'g1', undefined, true, '2026-12-07', ['asr', 'fitness']]);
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
}
ok('schedule: block only on its day (shared template copied), dedupe, overlap note, move across days, delete on one day, templates');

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

console.log(`\nverify-tools: ${passedCount()} checks passed`);

// Counter kinds (his ask 2026-12-13): how entries add up (total / best / latest), when a counter starts fresh
// (day / week / month / year / never) and what counts as winning (reach / stay under / beat my last one).
// Pure maths in utils/counterModel; the tool layer in tools/counters. Run: pnpm test:counter-kinds
import assert from 'node:assert/strict';
import { ok, passedCount } from './_harness.ts';
import { createDefaultState } from '../src/utils/loadState.ts';
import { sharedTools } from '../src/tools/index.ts';
import {
    barOf, beatStatus, counterMetOn, growthPercent, measureValue, nextPeriodStart, periodEnd, periodStart, pushHistory,
    rolloverCounterIfNeeded, winRule, withEntry, withMeasure
} from '../src/utils/counterModel.ts';
import { calculateCounterStats } from '../src/utils/counterStore.ts';

const base = (o: any = {}): any => ({ id: 'c', name: 'C', cadence: 'daily', targetCount: 10, backlog: 0, todayCount: 0, lastActiveDate: '2026-12-13', pastDaysCount: 0, pastTotalDid: 0, todayEvents: [], createdAt: 0, ...o });
let n = 0;
const ctxOn = (today: string) => ({ newId: () => `id${++n}`, now: new Date(`${today}T10:00:00`), today });
const run = (name: string, s: any, i: any, today = '2026-12-13') => (sharedTools as any)[name](s, i, ctxOn(today));
const withCounters = (...counters: any[]) => ({ ...createDefaultState(), counters });

// ---------- 1. values and entries ----------
{
    assert.equal(measureValue('total', [8, 10, 6]), 24);
    assert.equal(measureValue('best', [8, 10, 6]), 10);
    assert.equal(measureValue('latest', [8, 10, 6]), 6);
    assert.equal(measureValue('best', []), 0, 'no entry: 0');
    assert.deepEqual(withEntry([8, 10, 8], -8), { entries: [8, 10], changed: true }, 'a minus takes the latest entry of that size off');
    assert.deepEqual(withEntry([8, 10], -7), { entries: [8, 10], changed: false }, 'no entry of that size: nothing changes');
    assert.deepEqual(withEntry([0.1], 0.2).entries, [0.1, 0.2]);
}
ok('values: total adds up, best is the highest entry, latest the last; -v takes one entry of v off');

// ---------- 2. periods: weeks from Sunday, calendar months and years ----------
{
    assert.equal(periodStart('weekly', '2026-12-12'), '2026-12-06');
    assert.equal(periodStart('monthly', '2026-02-28'), '2026-02-01');
    assert.equal(periodStart('yearly', '2026-12-31'), '2026-01-01');
    assert.equal(nextPeriodStart('monthly', '2026-12-01'), '2027-01-01', 'December rolls into the next year');
    assert.equal(nextPeriodStart('yearly', '2026-01-01'), '2027-01-01');
    assert.equal(periodEnd('monthly', '2026-02-10'), '2026-02-28');
    assert.equal(periodEnd('monthly', '2028-02-10'), '2028-02-29', 'a leap year');
    assert.equal(periodEnd('monthly', '2026-04-03'), '2026-04-30');
    assert.equal(periodEnd('yearly', '2026-06-01'), '2026-12-31');
}
ok('periods: Sunday weeks, month lengths (incl. leap February), year boundary');

// ---------- 3. monthly and yearly reach counters roll over like weekly ----------
{
    // a 100-a-month reach counter: 30 in January, nothing in February, opened 2 March -> owes 70 + 100
    const m = rolloverCounterIfNeeded(base({ cadence: 'monthly', targetCount: 100, todayCount: 30, lastActiveDate: '2026-01-31' }), '2026-03-02');
    assert.deepEqual([m.backlog, m.pastDaysCount, m.pastTotalDid, m.todayCount, m.lastActiveDate], [170, 2, 30, 0, '2026-03-02']);
    const same = rolloverCounterIfNeeded(base({ cadence: 'monthly', todayCount: 5, lastActiveDate: '2026-03-01' }), '2026-03-31');
    assert.deepEqual([same.todayCount, same.lastActiveDate], [5, '2026-03-31'], 'same month: nothing closes');
    const y = rolloverCounterIfNeeded(base({ cadence: 'yearly', targetCount: 12, todayCount: 4, lastActiveDate: '2026-12-31' }), '2027-01-01');
    assert.deepEqual([y.backlog, y.pastDaysCount, y.todayCount], [8, 1, 0], 'a new year closes the old one');
    assert.equal(y.periodHistory, undefined, 'a reach counter keeps no history');
    // stats: a monthly pace over the days left
    const st = calculateCounterStats(base({ cadence: 'monthly', targetCount: 31, todayCount: 1, lastActiveDate: '2026-12-01' }), '2026-12-01');
    assert.equal(st.dailyPace, 1, '30 left over 31 days');
}
ok('monthly/yearly reach: target per period, backlog for missed months, pace over the days left');

// ---------- 4. old counters behave exactly as before (golden cases) ----------
{
    const d = rolloverCounterIfNeeded(base({ todayCount: 2, lastActiveDate: '2026-12-10' }), '2026-12-13');
    assert.deepEqual([d.backlog, d.pastDaysCount, d.pastTotalDid, d.todayCount], [28, 3, 2, 0], 'daily: 8 + 10 + 10');
    const keep = base({ todayCount: 2 });
    assert.equal(rolloverCounterIfNeeded(keep, '2026-12-13'), keep, 'daily, same day: the very same object');
    const w = rolloverCounterIfNeeded(base({ cadence: 'weekly', targetCount: 50, todayCount: 20, backlog: 5, lastActiveDate: '2026-12-01' }), '2026-12-13');
    assert.deepEqual([w.backlog, w.pastDaysCount, w.todayCount], [85, 2, 0], 'weekly: 5 + 30 + 50');
    const lim = base({ isNegative: true, targetCount: 30, todayCount: 40 });
    assert.deepEqual([counterMetOn(lim, '2026-12-13'), counterMetOn({ ...lim, todayCount: 30 }, '2026-12-13')], [false, true], 'a limit is met at or under');
    const reach = base({ todayCount: 10 });
    assert.equal(counterMetOn(reach, '2026-12-13'), true);
    assert.equal(winRule(reach), 'reach');
    const json = JSON.stringify(d);
    assert.ok(!/periodHistory|entries|measure|beatLast/.test(json), 'no new fields appear on an old counter');
    const face = base({ stepOrder: 'any', targetCount: 200, todayCount: 30, steps: [{ name: 'A', target: 100, done: 30 }, { name: 'B', target: 100 }], lastActiveDate: '2026-12-12' });
    const f = rolloverCounterIfNeeded(face, '2026-12-13');
    assert.deepEqual(f.steps!.map((s: any) => [s.done || 0, s.owed || 0]), [[0, 70], [0, 100]], 'items still carry their own shortfall');
}
ok('old counters unchanged: daily/weekly reach backlog, limit met, item carry-over, no new fields');

// ---------- 5. history: capped, missed best weeks never lower the bar, sales zeros count ----------
{
    let h: any[] = [];
    for (let i = 0; i < 120; i++) h = pushHistory(h, { start: `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, value: i });
    assert.equal(h.length, 104, 'capped to 104');
    assert.equal(h[h.length - 1].value, 119, 'newest last');
    // best weekly: logged 8 then 10 in the week of 29 Nov; nothing in the week of 6 Dec; opened 13 Dec
    const best = base({ cadence: 'weekly', measure: 'best', beatLast: true, targetCount: 0, entries: [8, 10], todayCount: 10, lastActiveDate: '2026-12-02' });
    const r = rolloverCounterIfNeeded(best, '2026-12-13');
    assert.deepEqual(r.periodHistory, [{ start: '2026-11-29', value: 10, entries: [8, 10] }], 'the empty week is not recorded; a closed week keeps its entries');
    assert.equal(r.entries, undefined, 'a new week starts with no entries');
    assert.equal(r.backlog, 0, 'beat counters build no backlog');
    // sales: total, monthly, beat last month; an empty month is a real 0
    const sales = base({ cadence: 'monthly', beatLast: true, targetCount: 0, todayCount: 500, lastActiveDate: '2026-10-15' });
    const s2 = rolloverCounterIfNeeded(sales, '2026-12-13');
    assert.deepEqual(s2.periodHistory, [{ start: '2026-10-01', value: 500 }, { start: '2026-11-01', value: 0 }]);
    assert.equal(s2.backlog, 0);
}
ok('history: 104 cap; a missed best week is not recorded (bar kept); an empty sales month is a 0');

// ---------- 6. beat my last one: first period, not met, met, growth ----------
{
    const first = base({ cadence: 'weekly', beatLast: true, targetCount: 0, todayCount: 6 });
    const b0 = beatStatus(first);
    assert.deepEqual([b0.first, b0.met, b0.bar, b0.growth], [true, false, null, null], 'first week: setting the bar, no nag');
    const withBar = { ...first, periodHistory: [{ start: '2026-11-29', value: 3 }, { start: '2026-12-06', value: 6 }] };
    assert.deepEqual([beatStatus(withBar).met, counterMetOn(withBar, '2026-12-13')], [false, false], 'equal is not yet');
    const beaten = { ...withBar, todayCount: 8 };
    assert.deepEqual([beatStatus(beaten).met, beatStatus(beaten).growth, counterMetOn(beaten, '2026-12-13')], [true, 33.3, true], '8 vs 6: +33.3%');
    assert.equal(growthPercent(5, 0), null, 'growth from 0: none');
    assert.equal(calculateCounterStats(beaten, '2026-12-13').isMet, true);
    assert.equal(calculateCounterStats(beaten, '2026-12-13').backlog, 0);
    assert.equal(winRule({ beatLast: true, isNegative: true }), 'beat', 'beat wins over a stray limit flag');
}
ok('beat: first period sets the bar; equal = not yet; strictly more = met; growth %');

// ---------- 7. per-item bars (Calisthenics: each item beats its own best set) ----------
{
    const cal = base({
        cadence: 'weekly', measure: 'best', beatLast: true, targetCount: 0, stepOrder: 'any', todayCount: 0,
        steps: [{ name: 'Pushups', target: 1, history: [{ start: '2026-12-06', value: 20 }] }, { name: 'Pullups', target: 1, history: [{ start: '2026-12-06', value: 6 }] }, { name: 'Dead hang', target: 1 }]
    });
    let s: any = withCounters(cal);
    s = run('update_counter', s, { name: 'C', item: 'Pullups', delta: 8 }).state;
    s = run('update_counter', s, { name: 'C', item: 'Pullups', delta: 5 }).state;
    s = run('update_counter', s, { name: 'C', item: 'Pushups', delta: 20 }).state;
    let st = beatStatus(s.counters[0]);
    assert.deepEqual(st.items!.map(x => [x.value, x.bar, x.beaten]), [[20, 20, false], [8, 6, true], [0, null, false]], 'best set per item vs its bar');
    assert.equal(st.met, false, 'Pushups only matched its bar');
    s = run('update_counter', s, { name: 'C', item: 'Pushups', delta: 21 }).state;
    st = beatStatus(s.counters[0]);
    assert.equal(st.met, true, 'every item with a bar beat it; Dead hang has none yet and does not block');
    s = run('update_counter', s, { name: 'C', item: 'Pushups', delta: -21 }).state;
    assert.equal(beatStatus(s.counters[0]).met, false, 'taking the set off undoes it');
    assert.throws(() => run('update_counter', s, { name: 'C', delta: 5 }), /give item/);
    assert.throws(() => run('update_counter', s, { name: 'C', item: 'Pushups', delta: -99 }), /No entry of 99/);
    const view = run('read_counters', s, {}).result.counters[0];
    assert.deepEqual([view.goal, view.measure, view.backlog, view.steps[1].best, view.steps[1].bar, view.steps[1].beaten], ['beat last', 'best', undefined, 8, 6, true]);
    // the week closes: each item's best becomes its bar
    const next = rolloverCounterIfNeeded(s.counters[0], '2026-12-20');
    assert.deepEqual(next.steps!.map((x: any) => barOf(x.history)), [20, 8, null]);
    assert.ok(next.steps!.every((x: any) => !x.entries && !x.done), 'items start the new week empty');
}
ok('items: each keeps its own best and bar; met when every item with a bar beat it; no-bar items never block');

// ---------- 8. tools: add/edit with plain words, latest body weight, measure switch ----------
{
    let s: any = withCounters();
    s = run('add_counter', s, { name: 'Body weight', measure: 'latest', cadence: 'weekly', goal: 'stay under', targetCount: 80, unit: 'kg' }).state;
    s = run('update_counter', s, { name: 'Body weight', delta: 81 }).state;
    s = run('update_counter', s, { name: 'Body weight', delta: 79.5 }).state;
    const bw = s.counters[0];
    assert.deepEqual([bw.measure, bw.isNegative, bw.todayCount, bw.entries], ['latest', true, 79.5, [81, 79.5]]);
    assert.equal(counterMetOn(bw, '2026-12-13'), true, 'latest 79.5 is under 80');
    assert.equal(calculateCounterStats(bw, '2026-12-13').backlog, 0, 'a latest carries nothing over');
    s = run('add_counter', s, { name: 'Sales', cadence: 'monthly', goal: 'beat last', unit: 'USD' }).state;
    const sales = s.counters[1];
    assert.deepEqual([sales.beatLast, sales.targetCount, sales.isNegative], [true, 0, undefined]);
    assert.throws(() => run('add_counter', s, { name: 'X', cadence: 'total', goal: 'beat last' }), /needs a period/);
    s = run('add_counter', s, { name: 'Old style', isNegative: true, targetCount: 30 }).state;
    assert.equal(s.counters[2].isNegative, true, 'isNegative input still works');
    s = run('edit_counter', s, { name: 'Old style', goal: 'beat last' }).state;
    assert.deepEqual([s.counters[2].beatLast, s.counters[2].isNegative], [true, undefined], 'beat and limit are exclusive');
    assert.throws(() => run('edit_counter', s, { name: 'Old style', cadence: 'total' }), /needs a period/);
    // a running count switched to best becomes one entry
    s = run('add_counter', s, { name: 'Pushups', targetCount: 50 }).state;
    s = run('update_counter', s, { name: 'Pushups', delta: 12 }).state;
    s = run('edit_counter', s, { name: 'Pushups', measure: 'best' }).state;
    assert.deepEqual([s.counters[3].entries, s.counters[3].todayCount], [[12], 12]);
    assert.deepEqual(withMeasure(s.counters[3], 'total').entries, undefined, 'back to total keeps the count, drops entries');
    s = run('add_counter', s, { name: 'Cal', measure: 'best', goal: 'beat last', cadence: 'weekly', steps: ['Pushups', 'Pullups'] }).state;
    assert.equal(s.counters[4].stepOrder, 'any', 'best items are counted one by one');
}
ok('tools: measure/goal/monthly in plain words; latest weigh-in under a limit; sales beat last month; isNegative kept');

// ---------- 9. a habit link on a best counter: tick logs a set, untick takes it off; past weeks move history ----------
{
    const { habitTools } = await import('../src/tools/habits.ts');
    const T = '2026-12-13';
    const cal = base({ id: 'cal', name: 'Calisthenics', cadence: 'weekly', measure: 'best', beatLast: true, targetCount: 0, stepOrder: 'any', steps: [{ name: 'Pullups', target: 1, history: [{ start: '2026-11-29', value: 4 }, { start: '2026-12-06', value: 6 }] }] });
    const h: any = { id: 'h', name: 'Workout', type: 'daily', desc: '1. [ ] Warm up\n2. [ ] +8 @Calisthenics/Pullups' };
    let s: any = { ...createDefaultState(), counters: [cal], activeRoutineId: 'r', routines: [{ id: 'r', name: 'R', start: '2026-11-01', habits: [h], templates: [], dayMapping: {}, dailyLogs: {} }] };
    const ctx = ctxOn(T);
    const item = (st: any) => st.counters[0].steps[0];
    s = habitTools.toggle_habit_step(s, { habitId: 'h', step: '2' }, ctx).state;
    assert.deepEqual([item(s).entries, item(s).done, s.counters[0].todayCount], [[8], 8, 8], 'tick = a set of 8');
    assert.equal(beatStatus(s.counters[0]).met, true, '8 beats last week\'s 6');
    s = habitTools.toggle_habit_step(s, { habitId: 'h', step: '2', completed: false }, ctx).state;
    assert.deepEqual([item(s).entries, s.counters[0].todayCount], [undefined, 0], 'untick takes that set off');
    // last week's tick: its best rises to 8 (a past untick never lowers a bar on a guess)
    s = habitTools.toggle_habit_step(s, { habitId: 'h', step: '2', date: '2026-12-08' }, ctx).state;
    assert.deepEqual(item(s).history.at(-1), { start: '2026-12-06', value: 8 });
    s = habitTools.toggle_habit_step(s, { habitId: 'h', step: '2', date: '2026-12-08', completed: false }, ctx).state;
    assert.deepEqual(item(s).history.at(-1), { start: '2026-12-06', value: 8 }, 'a week saved without its entries: the bar stays (no guess)');
    assert.equal(s.counters[0].backlog, 0, 'nothing owed');
    // a total-measure beat counter: a past tick adds to that period's value
    const sales = base({ cadence: 'monthly', beatLast: true, targetCount: 0, periodHistory: [{ start: '2026-11-01', value: 100 }] });
    const { recordPastDelta } = await import('../src/tools/counters.ts');
    assert.deepEqual(recordPastDelta(sales, 50, 'Sale', '2026-11-20', ctx).periodHistory, [{ start: '2026-11-01', value: 150 }]);
    assert.deepEqual(recordPastDelta(sales, -50, 'Sale', '2026-11-20', ctx).periodHistory, [{ start: '2026-11-01', value: 50 }]);
    assert.equal(recordPastDelta(sales, 50, 'Sale', '2026-12-20', ctx).periodHistory, sales.periodHistory, 'a future period is never written');
}
ok('habit link on a best counter: tick = +8 set, untick = -8; past ticks raise that week\'s best, never guess it down');

// ---------- 10. a past untick mirrors its tick (D114): closed best weeks keep their entries ----------
{
    const { habitTools } = await import('../src/tools/habits.ts');
    const T = '2026-12-13';
    const cal = base({ id: 'cal', name: 'Calisthenics', cadence: 'weekly', measure: 'best', beatLast: true, targetCount: 0, stepOrder: 'any', steps: [{ name: 'Pullups', target: 1 }] });
    const h: any = { id: 'h', name: 'Workout', type: 'daily', desc: '1. [ ] +8 @Calisthenics/Pullups' };
    let s: any = { ...createDefaultState(), counters: [cal], activeRoutineId: 'r', routines: [{ id: 'r', name: 'R', start: '2026-11-01', habits: [h], templates: [], dayMapping: {}, dailyLogs: {} }] };
    // last week: a set of 6 logged, then the week closes with best 6
    s = run('update_counter', s, { name: 'Calisthenics', item: 'Pullups', delta: 6 }, '2026-12-08').state;
    s.counters[0] = rolloverCounterIfNeeded(s.counters[0], T);
    const bar = (st: any) => barOf(st.counters[0].steps[0].history);
    assert.equal(bar(s), 6, 'week closed with best 6');
    s = habitTools.toggle_habit_step(s, { habitId: 'h', step: '1', date: '2026-12-08' }, ctxOn(T)).state;
    assert.equal(bar(s), 8, 'past tick +8: the bar is 8');
    s = habitTools.toggle_habit_step(s, { habitId: 'h', step: '1', date: '2026-12-08', completed: false }, ctxOn(T)).state;
    assert.equal(bar(s), 6, 'untick: back to 6, exactly mirroring the tick');
    assert.deepEqual(s.counters[0].steps[0].history, [{ start: '2026-12-06', value: 6, entries: [6] }]);
    // a past tick in an empty week makes that week; its untick removes it again (an empty best week is never kept)
    s = habitTools.toggle_habit_step(s, { habitId: 'h', step: '1', date: '2026-11-30' }, ctxOn(T)).state;
    assert.equal(s.counters[0].steps[0].history.length, 2);
    s = habitTools.toggle_habit_step(s, { habitId: 'h', step: '1', date: '2026-11-30', completed: false }, ctxOn(T)).state;
    assert.deepEqual(s.counters[0].steps[0].history.map((x: any) => x.start), ['2026-12-06']);
}
ok('past untick mirrors the tick: best 6, past +8 -> bar 8, untick -> bar 6; an emptied week is dropped');

// ---------- 11. unit per item ----------
{
    const { parseCounterSteps, formatCounterSteps, rebaseSteps, nextCounterStep } = await import('../src/utils/counterSteps.ts');
    const { resolveCounterLink, parseCounterLinks } = await import('../src/utils/counterLinks.ts');
    const items = parseCounterSteps(['Pushups x20 +5', 'Dead hang x30 +5 [sec]', 'Plank [ min ]', { name: 'Hold', target: 2, unit: 'sec' }]);
    assert.deepEqual(items.map(x => [x.name, x.target, x.step, x.unit]), [['Pushups', 20, 5, undefined], ['Dead hang', 30, 5, 'sec'], ['Plank', 1, undefined, 'min'], ['Hold', 2, undefined, 'sec']]);
    assert.equal(formatCounterSteps(items), 'Pushups x20 +5\nDead hang x30 +5 [sec]\nPlank [min]\nHold x2 [sec]', 'round trip');
    const prev: any = { steps: items, stepOrder: 'any', todayCount: 0 };
    assert.equal(rebaseSteps(prev, ['Pushups x20', 'Dead hang x40'], 'any').steps[1]!.unit, 'sec', 'named again without a unit: keeps it (like owed)');
    assert.equal(rebaseSteps(prev, ['Pushups x20', 'Dead hang x40'], 'any', false).steps[1]!.unit, undefined, 'the form text is the whole truth');
    assert.equal(nextCounterStep({ steps: [{ name: 'Dead hang', target: 30, unit: 'sec' }], stepOrder: 'any' }, 0), '0 of 1 items done; next unfinished: Dead hang 0/30 sec');
    let s: any = withCounters();
    s = run('add_counter', s, { name: 'Cal', measure: 'best', goal: 'beat last', cadence: 'weekly', unit: 'reps', steps: ['Pushups', 'Dead hang [sec]'] }).state;
    const out = run('update_counter', s, { name: 'Cal', item: 'Dead hang', delta: 45 });
    assert.match(out.result.message, /best this week 45 sec/);
    const view = run('read_counters', out.state, {}).result.counters[0];
    assert.deepEqual(view.steps.map((x: any) => x.unit), ['reps', 'sec'], 'read_counters: each item\'s unit (its own, else the counter\'s)');
    s = run('edit_counter', out.state, { name: 'Cal', steps: ['Pushups', 'Dead hang', 'Squats'] }).state;
    assert.equal(s.counters[0].steps[1].unit, 'sec', 'an agent editing items keeps the unit');
    const hit = resolveCounterLink(parseCounterLinks('+20 @Cal/Dead-hang')[0]!, s.counters);
    assert.equal(hit?.itemUnit, 'sec', 'a habit link knows the item unit (its chip says +20 sec)');
}
ok('unit per item: "[sec]" syntax round-trips; kept on edit; shown in messages, read_counters and links');

// ---------- 12. "Week starts on" ----------
{
    const { setWeekStart, weekStartOf, sundayOf, getWeekStart } = await import('../src/utils/localDate.ts');
    const { loadState } = await import('../src/utils/loadState.ts');
    const { inCurrentPeriod } = await import('../src/tools/counters.ts');
    // Sunday default = today's rule, byte for byte
    loadState(createDefaultState());
    assert.equal(getWeekStart(), 0);
    for (let d = '2026-12-01'; d < '2027-01-10'; d = nextPeriodStart('daily', d)) assert.equal(weekStartOf(d), sundayOf(d));
    const w = base({ cadence: 'weekly', targetCount: 50, todayCount: 20, backlog: 5, lastActiveDate: '2026-12-01' });
    assert.equal(JSON.stringify(rolloverCounterIfNeeded(w, '2026-12-13')), JSON.stringify({ ...w, lastActiveDate: '2026-12-13', todayCount: 0, backlog: 85, pastDaysCount: 2, pastTotalDid: 20, todayEvents: [] }), 'Sunday: as before');
    // the tool stores it (Sunday = absent) and every read follows the file
    let s: any = createDefaultState();
    s = run('set_week_start', s, { day: 'Friday' }).state;
    assert.equal(s.settings.weekStart, 5);
    assert.equal(run('set_week_start', s, { day: 'sun' }).state.settings.weekStart, undefined, 'Sunday is stored as absent');
    assert.throws(() => run('set_week_start', s, { day: 'x' }), /day is required/);
    loadState(s);
    assert.equal(getWeekStart(), 5, 'loadState sets the rule from settings');
    assert.equal(periodStart('weekly', '2026-12-13'), '2026-12-11', 'Sunday 13 Dec is in the week from Friday 11 Dec');
    assert.equal(periodEnd('weekly', '2026-12-13'), '2026-12-17');
    assert.equal(inCurrentPeriod(base({ cadence: 'weekly' }), '2026-12-11', '2026-12-13'), true);
    assert.equal(inCurrentPeriod(base({ cadence: 'weekly' }), '2026-12-10', '2026-12-13'), false, 'Thursday is last week now');
    const { buildDailyGist } = await import('../src/utils/dailyGist.ts');
    const weekly: any = { id: 'wh', name: 'Long run', type: 'weekly' };
    const r: any = { id: 'r', name: 'R', start: '2026-12-01', habits: [weekly], templates: [], dayMapping: {}, dailyLogs: { '2026-12-10': { wh: true } } };
    const doneSat = () => buildDailyGist({ routine: r }, '2026-12-12').habits.find((x: any) => x.id === 'wh')!.done;
    assert.equal(doneSat(), false, 'Saturday: a weekly habit done on Thursday was last week under a Friday start');
    setWeekStart(0);
    assert.equal(doneSat(), true, 'under Sunday it counts for this week');
    // switching the start day mid-week: this week's count is kept and runs to the next start day; no week closes twice
    setWeekStart(0);
    let c = base({ cadence: 'weekly', targetCount: 50, todayCount: 20, lastActiveDate: '2026-12-12' }); // Saturday, week from Sun 6 Dec
    setWeekStart(1); // now Monday
    const same = rolloverCounterIfNeeded(c, '2026-12-13');
    assert.deepEqual([same.todayCount, same.backlog, same.pastDaysCount], [20, 0, 0], 'Sun 13 Dec is still in the week from Mon 7 Dec: count kept, nothing closed');
    c = rolloverCounterIfNeeded(same, '2026-12-14');
    assert.deepEqual([c.todayCount, c.backlog, c.pastDaysCount], [0, 30, 1], 'Monday: that week closes once, with one target');
    setWeekStart(0);
}
ok('week start: Sunday default identical; set_week_start stores it; counters, inCurrentPeriod, weekly habits follow; a switch keeps the week');

console.log(`\nverify-counter-kinds: ${passedCount()} checks passed`);
process.exit(0);

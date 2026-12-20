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
import { beatLine } from '../src/utils/counterCopy.ts';
import { recordOf } from '../src/utils/counterModel.ts';
import { counterPeriodActive, counterStartsLater, rolloverScoped } from '../src/utils/counterScope.ts';

const periodStartPlus = (w: number) => { const d = new Date(Date.UTC(2020, 0, 5 + 7 * w)); return d.toISOString().slice(0, 10); };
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

// ---------- Starts on (his ask 2026-12-15): days before startDate add no target ----------
{
    // a life counter starting Sun 20 Dec, last opened Tue 15 Dec: 16..19 add nothing, 20 Dec adds one target
    const walk = base({ targetCount: 8000, lastActiveDate: '2026-12-15', startDate: '2026-12-20' });
    let c = rolloverScoped(walk, '2026-12-19', []);
    assert.deepEqual([c.backlog, c.pastDaysCount], [0, 0], 'before the start: nothing carried, no past day');
    assert.equal(counterPeriodActive(c, [], '2026-12-19'), false, 'no target on 19 Dec');
    assert.equal(counterStartsLater(c, '2026-12-19'), '2026-12-20');
    c = rolloverScoped(c, '2026-12-21', []);
    assert.deepEqual([c.backlog, c.pastDaysCount], [8000, 1], 'from the start day: missed 20 Dec carries one target');
    assert.equal(counterStartsLater(c, '2026-12-21'), null);
    // a count before the start is an extra (pays forward, like a routine counter off its days)
    const early = rolloverScoped(base({ lastActiveDate: '2026-12-18', todayCount: 3, startDate: '2026-12-20' }), '2026-12-19', []);
    assert.equal(early.backlog, -3);
    // a weekly counter: the week holding the start day is active
    assert.equal(counterPeriodActive(base({ cadence: 'weekly', startDate: '2026-12-20' }), [], '2026-12-15'), false);
    assert.equal(counterPeriodActive(base({ cadence: 'weekly', startDate: '2026-12-17' }), [], '2026-12-15'), true, 'Thu 17 is in the week from Sun 13');
    // tools: add_counter takes it (default today), edit_counter sets and clears it, read shows startsOn while ahead
    let r = run('add_counter', withCounters(), { name: 'Steps', targetCount: 8000, startDate: '2026-12-20' }, '2026-12-15');
    assert.equal(r.state.counters[0].startDate, '2026-12-20');
    assert.match(r.result.message, /starts 2026-12-20/);
    assert.equal(run('read_counters', r.state, {}, '2026-12-15').result.counters[0].startsOn, '2026-12-20');
    assert.equal(run('read_counters', r.state, {}, '2026-12-20').result.counters[0].startsOn, undefined, 'on the day: no hint');
    assert.equal(run('add_counter', withCounters(), { name: 'Now' }, '2026-12-15').state.counters[0].startDate, '2026-12-15', 'default: today');
    r = run('edit_counter', r.state, { name: 'Steps', startDate: '2026-12-22' }, '2026-12-15');
    assert.deepEqual([r.state.counters[0].startDate, r.result.changed], ['2026-12-22', ['startDate']]);
    r = run('edit_counter', r.state, { name: 'Steps', startDate: '' }, '2026-12-15');
    assert.equal(r.state.counters[0].startDate, '', "empty clears it to '' (kept, so a sync merge cannot restore the old date): every day counts");
    assert.equal(counterPeriodActive(r.state.counters[0], [], '2026-12-01'), true);
    // a never-reset counter has no start day: none stored, none announced
    const tot = run('add_counter', withCounters(), { name: 'Ever', cadence: 'total', startDate: '2027-01-01' }, '2026-12-15');
    assert.deepEqual([tot.state.counters[0].startDate, /starts/.test(tot.result.message), run('read_counters', tot.state, {}, '2026-12-15').result.counters[0].startsOn], [undefined, false, undefined]);
    assert.equal(counterStartsLater({ cadence: 'total', startDate: '2027-01-01' } as any, '2026-12-15'), null);
    // edit on a never-reset counter: no start day stored; switching to never-reset drops one
    let ev = run('edit_counter', tot.state, { name: 'Ever', startDate: '2027-01-01' }, '2026-12-15');
    assert.deepEqual([ev.state, ev.result.counter.startDate, /Nothing to change/.test(ev.result.message)], [undefined, undefined, true], 'nothing stored on a never-reset counter');
    ev = run('edit_counter', withCounters(base({ startDate: '2026-12-20' })), { name: 'C', cadence: 'total' }, '2026-12-15');
    assert.equal(ev.state.counters[0].startDate, undefined);
    // merge: '' (cleared = every day) wins over a date; real dates give the earliest
    let mg = run('merge_counters', withCounters(base({ id: 'a', name: 'A', startDate: '' }), base({ id: 'b', name: 'B', startDate: '2026-12-20' })), { name: 'AB', counters: ['A', 'B'] }, '2026-12-15');
    assert.equal(mg.state.counters.find((c: any) => c.name === 'AB').startDate, '');
    mg = run('merge_counters', withCounters(base({ id: 'a', name: 'A', startDate: '2026-12-22' }), base({ id: 'b', name: 'B', startDate: '2026-12-20' })), { name: 'AB', counters: ['A', 'B'] }, '2026-12-15');
    assert.equal(mg.state.counters.find((c: any) => c.name === 'AB').startDate, '2026-12-20');
    // life counter periods: on from the start, off before, the start week scanned (yearly: no 365-day scan needed)
    const yr = base({ cadence: 'yearly', startDate: '2026-03-10' });
    assert.deepEqual([counterPeriodActive(yr, [], '2027-05-01'), counterPeriodActive(yr, [], '2025-05-01'), counterPeriodActive(yr, [], '2026-01-05')], [true, false, true]);
    assert.throws(() => run('edit_counter', r.state, { name: 'Steps', startDate: '20 Dec' }, '2026-12-15'), /YYYY-MM-DD/);
}
ok('starts on: no target or carry-over before the start day (life and weekly); add/edit/read_counters take and show it');

// ---------- PR (his ask 2026-12-15): beat last week, and keep the best week ever ----------
{
    // his Calisthenics: weekly, reps add up through the week, each exercise beats its own last week
    let s: any = withCounters();
    s = run('add_counter', s, { name: 'Cal', cadence: 'weekly', goal: 'beat last', measure: 'total', steps: ['Push-ups', 'Pull-ups'], stepOrder: 'any' }, '2026-12-20').state;
    const log = (item: string, delta: number, day: string) => { s = run('update_counter', s, { name: 'Cal', item, delta }, day).state; };
    const view = (day: string) => run('read_counters', s, {}, day).result.counters[0];
    const item = (day: string, name: string) => view(day).steps.find((x: any) => x.name === name);
    // week 1 (Sun 20 Dec): 20 + 20 push-ups add up to 40
    log('Push-ups', 20, '2026-12-20'); log('Push-ups', 20, '2026-12-22'); log('Pull-ups', 5, '2026-12-22');
    assert.equal(item('2026-12-22', 'Push-ups').done, 40, 'two sets of 20 add up to 40');
    assert.equal(view('2026-12-22').firstPeriod, true, 'first week: setting the bar, no PR yet');
    assert.equal(item('2026-12-22', 'Push-ups').record, null);
    // week 2: push-ups 30 (bar 40, PR 40: not beaten); pull-ups 8 (bar 5: beaten and a new PR)
    log('Push-ups', 30, '2026-12-27'); log('Pull-ups', 8, '2026-12-29');
    let pu = item('2026-12-29', 'Push-ups'), pl = item('2026-12-29', 'Pull-ups');
    assert.deepEqual([pu.done, pu.bar, pu.record, pu.beaten, pu.newRecord], [30, 40, 40, false, undefined]);
    assert.deepEqual([pl.done, pl.bar, pl.record, pl.beaten, pl.newRecord], [8, 5, 5, true, true]);
    // week 3: the bar is last week (30), the PR stays the best week (40)
    log('Push-ups', 35, '2027-01-03');
    pu = item('2027-01-03', 'Push-ups');
    assert.deepEqual([pu.bar, pu.record, pu.beaten, pu.newRecord], [30, 40, true, undefined], 'beat last week, still under the PR');
    log('Push-ups', 10, '2027-01-05');
    pu = item('2027-01-05', 'Push-ups');
    assert.deepEqual([pu.done, pu.beaten, pu.newRecord], [45, true, true], '45 beats the PR of 40: new PR');
    const cal = rolloverScoped(s.counters[0], '2027-01-05', []);
    assert.equal(beatLine(cal), 'This week: 1 of 2 beaten · 1 new PR');
    // a skipped week: its bar is 0 (nothing done is a real 0), the PR remembers 45
    pu = item('2027-01-18', 'Push-ups');
    assert.deepEqual([pu.bar, pu.record], [0, 45], 'after a missed week the bar drops, the PR stays');
    // reps logged before the start day (20 Dec) are extras: that week sets no bar and no PR
    let pre: any = withCounters();
    pre = run('add_counter', pre, { name: 'Pre', cadence: 'weekly', goal: 'beat last', measure: 'total', steps: ['Push-ups'], stepOrder: 'any', startDate: '2026-12-20' }, '2026-12-16').state;
    pre = run('update_counter', pre, { name: 'Pre', item: 'Push-ups', delta: 50 }, '2026-12-16').state;
    let pv = run('read_counters', pre, {}, '2026-12-21').result.counters[0];
    assert.deepEqual([pv.firstPeriod, pv.steps[0].bar, pv.steps[0].record], [true, null, null], 'the week of 13 Dec (before the start) is not the bar');
    pre = run('update_counter', pre, { name: 'Pre', item: 'Push-ups', delta: 30 }, '2026-12-21').state;
    pv = run('read_counters', pre, {}, '2027-01-11').result.counters[0]; // week of 20 Dec = 30, week of 27 Dec missed = 0, now week of 10 Jan
    assert.deepEqual([pv.steps[0].bar, pv.steps[0].record], [0, 30], 'after the start: weeks are recorded, a missed one as 0');
    pv = run('read_counters', pre, {}, '2026-12-28').result.counters[0];
    assert.deepEqual([pv.steps[0].bar, pv.steps[0].record], [30, 30]);
    // a late tick for a day before the start (a habit step ticked for 18 Dec on 22 Dec) sets no bar
    const { recordPastDelta: late } = await import('../src/tools/counters.ts');
    const started: any = rolloverScoped(base({ cadence: 'weekly', beatLast: true, targetCount: 0, startDate: '2026-12-20', lastActiveDate: '2026-12-22' }), '2026-12-22', []);
    assert.equal(late(started, 20, 'habit', '2026-12-18', ctxOn('2026-12-22')).periodHistory, undefined, 'pre-start week not recorded');
    assert.equal(late({ ...started, startDate: undefined }, 20, 'habit', '2026-12-18', ctxOn('2026-12-22')).periodHistory?.length, 1, 'without a start day it is');
    // switching how entries count clears the closed periods: a best set is not a week's total
    const sw = withMeasure(base({ cadence: 'weekly', beatLast: true, measure: 'best', periodHistory: [{ start: '2026-12-06', value: 20 }], steps: [{ name: 'P', target: 1, history: [{ start: '2026-12-06', value: 20 }] }], stepOrder: 'any' }), 'total');
    assert.deepEqual([sw.periodHistory, sw.steps[0].history], [undefined, undefined], 'fresh bar and PR after a measure switch');
    // a counter without items: the line shows the PR
    let one = base({ cadence: 'weekly', beatLast: true, targetCount: 0, unit: 'reps', todayCount: 30, periodHistory: [{ start: '2026-12-06', value: 50 }, { start: '2026-12-13', value: 25 }], lastActiveDate: '2026-12-21' });
    assert.equal(beatLine(one), 'This week: 30 reps · Last week: 25 reps · +20% · PR 50 reps');
    assert.equal(beatLine({ ...one, todayCount: 51 }), 'This week: 51 reps · Last week: 25 reps · +104% · new PR');
    assert.deepEqual([run('read_counters', withCounters(one), {}, '2026-12-21').result.counters[0].record], [50]);
    // the record survives the 104-period trim; a tie keeps the first week that reached it
    let h: any[] = [];
    for (let w = 0; w < 120; w++) h = pushHistory(h, { start: periodStartPlus(w), value: w === 2 ? 99 : w === 50 ? 99 : 10 });
    assert.equal(h.length, 104, 'still 104 periods');
    assert.deepEqual(recordOf(h), { start: periodStartPlus(2), value: 99 }, 'the PR from week 3 is kept although older than 104 weeks; tie: the first one');
    assert.equal(h[h.length - 1]!.start, periodStartPlus(119), 'the bar is still the latest week');
    // an untick in the PR week lowers it, and the PR follows what is really logged
    one = base({ cadence: 'weekly', beatLast: true, targetCount: 0, periodHistory: [{ start: '2026-12-06', value: 50 }, { start: '2026-12-13', value: 25 }], lastActiveDate: '2026-12-21' });
    const { recordPastDelta } = await import('../src/tools/counters.ts');
    const after = recordPastDelta(one, -30, 'untick', '2026-12-08', ctxOn('2026-12-21'));
    assert.equal(recordOf(after.periodHistory)?.value, 25, 'PR week lowered to 20: the PR is now 25');
}
ok('PR: weekly totals add up, the bar is last week, the PR is the best week ever (kept past the trim, ties to the first), shown in read_counters and the beat line');

// ---------- logs (his ask 2026-12-16): a burst of taps is one line, not a line per rep ----------
{
    const { withLogged } = await import('../src/tools/counters.ts');
    const at = (time: string) => ({ newId: () => `ev${++n}`, now: new Date(`2026-12-21T${time}`), today: '2026-12-21' });
    let s: any = withCounters();
    s = run('add_counter', s, { name: 'Cal', cadence: 'weekly', goal: 'beat last', steps: ['Push-ups', 'Band pull-aparts'], stepOrder: 'any' }, '2026-12-21').state;
    const tap = (item: string, delta: number, time: string) => { s = { ...s, counters: s.counters.map((c: any) => (sharedTools as any).update_counter({ ...s, counters: [c] }, { name: 'Cal', item, delta }, at(time)).state.counters[0]) }; };
    const lines = () => s.counters[0].todayEvents.map((e: any) => `${e.timeStr} ${e.amount > 0 ? '+' : ''}${e.amount} ${e.why}`);
    for (let i = 0; i < 13; i++) tap('Band pull-aparts', 1, `07:04:${String(10 + i * 2).padStart(2, '0')}`); // 13 taps, 2 s apart
    assert.deepEqual(lines(), ['07:04 +13 Band pull-aparts'], '13 taps of +1 = one line');
    tap('Band pull-aparts', -1, '07:04:50');
    assert.deepEqual(lines(), ['07:04 +12 Band pull-aparts'], 'a minus right after joins the line');
    tap('Push-ups', 5, '07:05:00');
    tap('Band pull-aparts', 1, '07:05:10');
    assert.deepEqual(lines(), ['07:05 +1 Band pull-aparts', '07:05 +5 Push-ups', '07:04 +12 Band pull-aparts'], 'another item in between starts a new line');
    tap('Band pull-aparts', -1, '07:05:20');
    assert.deepEqual(lines(), ['07:05 +5 Push-ups', '07:04 +12 Band pull-aparts'], 'a tap and its undo cancel out');
    tap('Push-ups', 20, '07:30:00');
    assert.deepEqual(lines()[0], '07:30 +20 Push-ups', 'after a rest of over a minute: a new line (a new set)');
    assert.equal(s.counters[0].todayCount, 37, 'counts are exact: 12 + 5 + 20');
    // best/latest entries (sets, weigh-ins) and note lines never join
    const e = (amount: number, t: number, why = 'X') => ({ id: `e${t}`, timestamp: t, timeStr: '07:00', amount, why });
    assert.equal(withLogged([e(20, 0)], e(20, 1000), false).length, 2, 'two sets of 20 stay two lines');
    assert.equal(withLogged([e(0, 0, 'note')], e(0, 1000, 'note')).length, 2, 'note lines stay apart');
    assert.equal(withLogged([e(1, 0, 'morning')], e(1, 1000, 'evening'), true).length, 2, 'different reasons stay apart');
    // a minus below 0 moves nothing and logs nothing, so a +5 after it is a clean +5 line (lines always add up to the count)
    let z: any = withCounters(base({ name: 'Z', todayCount: 0, lastActiveDate: '2026-12-21' }));
    z = (sharedTools as any).update_counter(z, { name: 'Z', delta: -5 }, at('08:00:00')).state;
    assert.deepEqual([z.counters[0].todayCount, z.counters[0].todayEvents.length], [0, 0]);
    z = (sharedTools as any).update_counter(z, { name: 'Z', delta: 5 }, at('08:00:20')).state;
    assert.deepEqual([z.counters[0].todayCount, z.counters[0].todayEvents.map((x: any) => x.amount)], [5, [5]]);
    z = (sharedTools as any).update_counter(z, { name: 'Z', delta: -8 }, at('08:00:30')).state;
    assert.deepEqual([z.counters[0].todayCount, z.counters[0].todayEvents.length], [0, 0], 'only -5 really moved: the +5 line nets 0 and goes');
}
ok('logs: taps on one item within a minute join one line (+13, not 13 lines), undo cancels, new item or a rest starts a new line; sets and notes never join');

// ---------- demo links on items (my ask 2026-12-18) ----------
{
    const { parseCounterSteps, formatCounterSteps, rebaseSteps } = await import('../src/utils/counterSteps.ts');
    const g = 'https://example.com/pull-up.gif';
    assert.deepEqual(parseCounterSteps([`Dead hang x30 +5 [sec] ${g}`])[0], { name: 'Dead hang', target: 30, step: 5, unit: 'sec', link: g }, 'text: link last, after the unit');
    assert.deepEqual(parseCounterSteps([`Pull-ups <${g}>`])[0], { name: 'Pull-ups', target: 1, link: g }, 'angle brackets allowed');
    assert.equal(parseCounterSteps(['Bad javascript:alert(1)'])[0]!.link, undefined, 'only http(s) is a link');
    assert.deepEqual(parseCounterSteps(['https://example.com/media/pull-up_negative.gif'])[0], { name: 'pull up negative', target: 1, link: 'https://example.com/media/pull-up_negative.gif' }, 'a line that is only a link keeps it, named from the file');
    assert.equal(parseCounterSteps(['https://www.example.com/'])[0]!.name, 'example.com', 'no file: named from the site');
    assert.equal(parseCounterSteps(['https://example.com/50%'])[0]!.name, '50%', 'a bad % escape never throws');
    assert.deepEqual(parseCounterSteps(['https://cdn.example.com/squat-x20.gif'])[0], { name: 'squat x20', target: 1, link: 'https://cdn.example.com/squat-x20.gif' }, 'a file name is never read as a count');
    assert.equal(parseCounterSteps([{ name: 'X', target: 1, link: 'javascript:alert(1)' }])[0]!.link, undefined, 'stored non-http links are dropped');
    assert.equal(parseCounterSteps([{ name: 'X', target: 1, link: g }])[0]!.link, g, 'stored link survives a reload');
    assert.equal(formatCounterSteps(parseCounterSteps([`Dead hang x30 [sec] ${g}`])), `Dead hang x30 [sec] ${g}`, 'round trip through the form text');
    const prev = { steps: parseCounterSteps([`Pull-ups ${g}`]), stepOrder: 'any' as const, todayCount: 0 };
    assert.equal(rebaseSteps(prev, ['Pull-ups x10'], 'any').steps[0]!.link, g, 'an agent naming the item again keeps its link');
    assert.equal(rebaseSteps(prev, ['Pull-ups x10'], 'any', false).steps[0]!.link, undefined, 'the form is the whole truth: a deleted link goes');
    let s: any = withCounters();
    s = run('add_counter', s, { name: 'Workout', cadence: 'weekly', goal: 'beat last', stepOrder: 'any', steps: [`Pull-ups ${g}`, 'Push-ups'] }).state;
    s = run('edit_counter', s, { name: 'Workout', steps: ['Pull-ups', 'Push-ups', `Squats ${g}`] }).state;
    assert.deepEqual(s.counters[0].steps.map((x: any) => x.link), [g, undefined, g], 'edit_counter keeps and adds links');
    assert.equal(run('read_counters', s, {}).result.counters[0].steps[0].link, g, 'read_counters shows a beat counter\'s item link');
}
ok('demo links: an item may end with an http(s) link; it survives reloads, the form round trip and agent edits; other schemes are dropped');

console.log(`\nverify-counter-kinds: ${passedCount()} checks passed`);
process.exit(0);

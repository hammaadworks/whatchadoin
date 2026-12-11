// Timelog (audit Phase 3.1): one shared list of deliberate time entries, minutes always derived from start/end.
// Pure checks on src/utils/timeLog.ts, no data file. Run: pnpm test:timelog
import assert from 'node:assert/strict';
import { ok, passedCount } from './_harness.ts';
import { addTimeEntry, editTimeEntry, deleteTimeEntry, minutesOf, summarizeTime, timeEntriesCsv, migrateRoutineTimeLogs, rangeEndingAt, linkedMinutes, guessRange, parseQuickTime } from '../src/utils/timeLog.ts';
import { timelogTools, habitPlannedVsActual, shouldAskHowLong, runningTimer, plannedMinutes, plannedVsActual, minutesOn, suggestLog, streakOf } from '../src/tools/timelog.ts';
import { createDefaultState, loadState } from '../src/utils/loadState.ts';

const ctx = { today: '2026-12-07', newId: (() => { let n = 0; return () => `t${++n}`; })() };

// ---------- add: times normalised, minutes derived, guards ----------
let r = addTimeEntry([], { start: '9:30 AM', end: '10:15', note: 'Deep work' }, ctx);
assert.ok(r.ok);
assert.deepEqual({ ...r.entry, id: 'x' }, { id: 'x', date: '2026-12-07', start: '09:30', end: '10:15', note: 'Deep work' }, 'date defaults to today, times as HH:MM, private + not billable by default (no keys)');
assert.equal(minutesOf(r.entry!), 45);
let list = r.list!;
assert.equal(addTimeEntry(list, { start: '11:00', end: '10:00' }, ctx).error, 'End is before start. Add overnight: true for a range past midnight.');
const night = addTimeEntry(list, { start: '23:30', end: '00:30', overnight: true, note: 'Doomscroll' }, ctx);
assert.equal(minutesOf(night.entry!), 60, 'overnight range');
assert.match(addTimeEntry(list, { start: 'soon', end: '10:00' }, ctx).error!, /start/i);
assert.match(addTimeEntry(list, { date: '7 Dec', start: '9:00', end: '10:00' }, ctx).error!, /date/i);
const long = addTimeEntry(list, { start: '08:00', end: '17:30' }, ctx);
assert.ok(long.ok && long.warnings!.some(w => /over 8 h/.test(w)), 'warns, never refuses, a long entry');
const overlap = addTimeEntry(list, { start: '10:00', end: '10:30' }, ctx);
assert.ok(overlap.warnings!.some(w => /overlaps/.test(w)), 'warns on overlap');
const again = addTimeEntry(list, { start: '09:30', end: '10:15', note: 'deep work' }, ctx);
assert.equal(again.entry!.id, r.entry!.id, 'the same entry twice is one entry (retries, double taps)');
assert.equal(again.deduped, true);
assert.equal(again.list!.length, 1);
assert.equal(addTimeEntry(list, { start: '10:00', end: '11:00', rate: -5 }, ctx).error, 'Rate must be a positive number per hour.');
ok('add: HH:MM, derived minutes, end-before-start refused (overnight allowed), 8 h + overlap warnings, dedupe');

// ---------- links: a habit's minutes are reported with it; a range links to a minutes counter ----------
const counters = [{ id: 'c1', name: 'Doomscroll', unit: 'minutes' }, { id: 'c2', name: 'Pushups', unit: 'reps' }];
const ds = addTimeEntry([], { start: '12:00', end: '12:30', note: 'doomscrolled' }, { ...ctx, counters });
assert.equal(ds.entry!.counterId, 'c1', 'a range whose note names a minutes counter links to it');
assert.equal(addTimeEntry([], { start: '12:00', end: '12:30', note: 'pushups' }, { ...ctx, counters }).entry!.counterId, undefined, 'only minutes counters');
ok('links: note naming a minutes counter links counterId');

// ---------- edit / delete ----------
list = addTimeEntry(addTimeEntry([], { start: '09:00', end: '10:00', client: 'Acme', billable: true, rate: 1200 }, ctx).list!, { date: '2026-12-08', start: '14:00', end: '15:30', client: 'Acme', billable: true }, ctx).list!;
const e = editTimeEntry(list, list[0]!.id, { end: '09:45' });
assert.equal(minutesOf(e.entry!), 45);
assert.equal(e.entry!.client, 'Acme', 'edit keeps other fields');
assert.equal(editTimeEntry(list, list[0]!.id, { end: '08:00' }).error, 'End is before start. Add overnight: true for a range past midnight.');
assert.equal(editTimeEntry(list, 'nope', { end: '08:00' }).error, 'No time entry with id "nope".');
assert.equal(editTimeEntry(list, list[0]!.id, { billable: false }).entry!.billable, undefined, 'off = no key');
assert.equal(deleteTimeEntry(list, list[0]!.id).list!.length, 1);
assert.equal(deleteTimeEntry(list, 'nope').error, 'No time entry with id "nope".');
ok('edit keeps fields and re-validates; delete by id; unknown id is a clear error');

// ---------- summary for AI and invoices ----------
list = e.list!;
const s = summarizeTime(list, { from: '2026-12-01', to: '2026-12-31' });
assert.equal(s.totalMinutes, 135);
assert.deepEqual(s.byClient, { Acme: 135 });
assert.deepEqual(s.byDay, { '2026-12-07': 45, '2026-12-08': 90 });
assert.deepEqual(s.byWeek, { '2026-12-06': 135 }, 'weeks start Sunday, as in the app');
assert.equal(s.billableMinutes, 135);
assert.equal(s.amount, 900, 'money only from entries with a rate: 45 min × 1200/h; the entry without a rate adds no money');
assert.equal(s.unpricedBillableMinutes, 90);
assert.equal(s.entries[0]!.minutes, 45, 'each entry carries its minutes');
const empty = summarizeTime(list, { from: '2026-11-01', to: '2026-11-30' });
assert.equal(empty.message, 'No time entries between 2026-11-01 and 2026-11-30. That means nothing was logged, not that nothing was done.');
assert.equal(summarizeTime(list, { from: '2026-12-01', to: '2026-12-31', client: 'acme', billable: true }).entries.length, 2, 'client filter ignores case');
const pub = summarizeTime([...list, { id: 'p', date: '2026-12-07', start: '18:00', end: '19:00', isPublic: true }], { from: '2026-12-07', to: '2026-12-07', publicOnly: true });
assert.deepEqual(pub.entries.map(x => x.id), ['p'], 'Public Mode: public entries only');
ok('summary: entries with minutes, totals by client/day/week, billable amount only with a rate, honest empty message, filters');

// ---------- CSV (Timelog tab export) ----------
const csv = timeEntriesCsv([{ id: 'a', date: '2026-12-07', start: '09:00', end: '10:30', client: 'A, "B"', note: 'x', billable: true, rate: 1000 }]);
assert.equal(csv.split('\n')[0], 'date,start,end,minutes,habit,client,project,billable,rate,amount,note');
assert.equal(csv.split('\n')[1], '2026-12-07,09:00,10:30,90,,"A, ""B""",,yes,1000,1500,x');
assert.equal(timeEntriesCsv([{ id: 'h', date: '2026-12-07', start: '07:00', end: '07:45', habitId: 'hb' }], (id) => (id === 'hb' ? 'Boxing' : undefined)).split('\n')[1],
    '2026-12-07,07:00,07:45,45,Boxing,,,no,,,', 'habit (or goal) name for linked entries');
ok('CSV: header, quoted fields, minutes and amount derived');

// ---------- migration of the old per-routine logs ----------
const migrated = migrateRoutineTimeLogs([{ id: 'r', timeLogs: { '2026-09-28': [], '2026-10-13': [{ id: 'tl-1', startTime: '07:00', endTime: '23:00', desc: 'Overslept Sleep', duration: 0 }] } }, { id: 'r2', timeLogs: { '2026-10-14': [{ id: 'tl-2', startTime: '12:00 PM', endTime: '1:30 PM', desc: '', tagGoalId: 'h1' }] } }]);
assert.deepEqual(migrated, [
    { id: 'tl-1', date: '2026-10-13', start: '07:00', end: '23:00', note: 'Overslept Sleep' },
    { id: 'tl-2', date: '2026-10-14', start: '12:00', end: '13:30', goalId: 'h1' },
]);
ok('migration: old {startTime,endTime,desc} per routine → one shared list, 12 h times converted');

// ---------- "How long?" after a tick (UX rule 1): planned first, ranges end now, never invented ----------
assert.deepEqual(rangeEndingAt(new Date(2026, 11, 7, 10, 15), 45), { date: '2026-12-07', start: '09:30', end: '10:15' });
assert.deepEqual(rangeEndingAt(new Date(2026, 11, 7, 0, 20), 30), { date: '2026-12-06', start: '23:50', end: '00:20', overnight: true }, 'past midnight: starts the day before');
ok('how long: a picked length ends now (overnight handled)');

// ---------- D102 when a one-tap Log happened; D101 the ✎ box ----------
const four = new Date(2026, 11, 8, 16, 0);
assert.deepEqual(guessRange(four, 30, { start: 450, end: 480 }, 60), { date: '2026-12-08', start: '07:30', end: '08:00' }, 'push-ups 7:30-8 ticked at 4 pm: the planned slot');
assert.deepEqual(guessRange(new Date(2026, 11, 8, 8, 30), 30, { start: 450, end: 480 }, 60), { date: '2026-12-08', start: '08:00', end: '08:30' }, 'within an hour of the slot: ends now');
assert.deepEqual(guessRange(four, 30, null, 60), { date: '2026-12-08', start: '15:30', end: '16:00' }, 'untimed: ends now');
assert.deepEqual(parseQuickTime('10', four), { date: '2026-12-08', start: '15:50', end: '16:00' });
assert.deepEqual(parseQuickTime('1h30', four), { date: '2026-12-08', start: '14:30', end: '16:00' });
assert.deepEqual(parseQuickTime('7:30-8', four), { date: '2026-12-08', start: '07:30', end: '08:00' }, 'a bare hour: the latest one not after now');
assert.deepEqual(parseQuickTime('2-3', four), { date: '2026-12-08', start: '14:00', end: '15:00' });
assert.deepEqual(parseQuickTime('7:30 20m', four), { date: '2026-12-08', start: '07:30', end: '07:50' });
assert.deepEqual(parseQuickTime('2pm-3pm', four), { date: '2026-12-08', start: '14:00', end: '15:00' });
for (const bad of ['abc', '8-7', '0', '7-7:20pm', '25:00-26']) assert.equal(parseQuickTime(bad, four), null, `refused: ${bad}`);
ok('D102 smart guess (now vs planned slot); D101 ✎ parser ("10", "7:30-8", "7:30 20m"; never the future)');

// ---------- state for the tools: one routine with Boxing (60m) and Dhikr (5m) ----------
const base = createDefaultState();
base.routines[0]!.habits = [{ id: 'hb', name: 'Boxing', time: '60' }, { id: 'hd', name: 'Dhikr', time: '5' }] as any;
const at = (h: number, m: number, d = 7) => new Date(2026, 11, d, h, m);

// D96/D100: only Track time habits ask; every other tick is just a tick
assert.equal(shouldAskHowLong(base, 'hb', '2026-12-07', '2026-12-07'), false, 'Track time is off by default');
const tracked = structuredClone(base);
tracked.routines[0]!.habits = [{ id: 'hb', name: 'Boxing', time: '60', trackTime: true, autoDone: true }, { id: 'hd', name: 'Dhikr', time: '5' }, { id: 'lld', name: 'LLD', time: '45', trackTime: true, autoDone: true }, { id: 'pu', name: 'Push-ups 100', time: '45', trackTime: true }] as any;
assert.equal(shouldAskHowLong(tracked, 'hb', '2026-12-07', '2026-12-07'), true);
assert.equal(shouldAskHowLong(tracked, 'hb', '2026-12-06', '2026-12-07'), false, 'a past day: "ends now" would be invented');
assert.equal(shouldAskHowLong({ ...tracked, settings: { ...tracked.settings, askHowLong: false } }, 'hb', '2026-12-07', '2026-12-07'), false, 'setting off');
const part = timelogTools.add_timelog!(tracked, { habit: 'Boxing', start: '07:00', end: '07:20', date: '2026-12-07' }).state!;
assert.equal(shouldAskHowLong(part, 'hb', '2026-12-07', '2026-12-07'), true, 'a partial day still asks (sessions add up)');
const full = timelogTools.add_timelog!(part, { habit: 'Boxing', start: '18:00', end: '18:40', date: '2026-12-07' }).state!;
assert.equal(shouldAskHowLong(full, 'hb', '2026-12-07', '2026-12-07'), false, 'the plan is met: nothing left to ask');
ok('ask how long: Track time only (D96), today only, setting, stops once the plan is met');

// D97 the one bank: 3 × 15 min of LLD = 45 / 45, ticked by itself; 15 means 15
let lld = tracked;
for (const [a, b] of [['07:00', '07:15'], ['13:00', '13:15']]) lld = timelogTools.add_timelog!(lld, { habit: 'LLD', start: a, end: b, date: '2026-12-07' }).state!;
assert.equal(minutesOn(lld, 'lld', '2026-12-07'), 30);
assert.notEqual((lld.routines[0]!.dailyLogs as any)?.['2026-12-07']?.lld, true, '30 / 45 is not done (D98: showing up is not keeping your word)');
const third = timelogTools.add_timelog!(lld, { habit: 'LLD', start: '21:00', end: '21:15', date: '2026-12-07' });
assert.equal((third.state!.routines[0]!.dailyLogs as any)['2026-12-07'].lld, true, 'the third session reaches 45: ticked by itself');
assert.equal((third.result as any).ticked, true);
const stepped = (await import('../src/tools/progress.ts')).progressTools.log_partial_progress!(lld, { habitId: 'lld', progressAmount: 15, date: '2026-12-07' }).state!;
assert.equal((stepped.routines[0]!.dailyLogs as any)['2026-12-07'].lld, true, '+15m step on top of 30 logged minutes completes it (one bank)');
assert.equal(minutesOn(stepped, 'lld', '2026-12-07'), 45);
// the timer: one short session no longer ticks a tracked habit
const lldRun = timelogTools.start_timer!(tracked, { habit: 'LLD' }, { now: at(7, 0) }).state!;
const lldStop = timelogTools.stop_timer!(lldRun, {}, { now: at(7, 15), newId: () => 'ls' });
assert.notEqual((lldStop.state!.routines[0]!.dailyLogs as any)?.['2026-12-07']?.lld, true, '15 min of 45: not ticked');
assert.equal((lldStop.result as any).ticked, false);
assert.match(String((lldStop.result as any).message), /15 \/ 45/);
// D101: the toast's one-tap Log offers what is left
const sug = suggestLog(lld, 'lld', new Date());
assert.ok(sug.minutes === 45 || sug.minutes === 15, 'left of the plan (today vs this fixed test day)');
ok('D97 one bank: sessions add up, tick at the plan, steps count too; ■ after one short session does not tick');
// review 2026-12-08: a +5m step never unticks a habit he already ticked; ■ only reports "ticked" when it changed the tick
{
    const prog = (await import('../src/tools/progress.ts')).progressTools;
    const ticked = timelogTools.add_timelog!(tracked, { habit: 'Boxing', start: '06:00', end: '07:00', date: '2026-12-07' }).state!;
    const stepAfter = prog.log_partial_progress!(ticked, { habitId: 'hb', progressAmount: 5, date: '2026-12-07' }).state!;
    assert.equal((stepAfter.routines[0]!.dailyLogs as any)['2026-12-07'].hb, true, 'a step on a done habit keeps it done');
    const doneFirst = (await import('../src/tools/habits.ts')).habitTools.toggle_habit_log!(base, { habitId: 'hb', date: '2026-12-07', completed: true }).state!;
    const run2 = timelogTools.start_timer!(doneFirst, { habit: 'Boxing' }, { now: at(9, 0) }).state!;
    assert.equal((timelogTools.stop_timer!(run2, {}, { now: at(9, 20), newId: () => 'z' }).result as any).ticked, false, 'already done: Undo must not untick it');
    const noPlan = structuredClone(tracked);
    (noPlan.routines[0]!.habits as any[]).push({ id: 'free', name: 'Free reading', trackTime: true, autoDone: true });
    const run3 = timelogTools.start_timer!(noPlan, { habit: 'Free reading' }, { now: at(10, 0) }).state!;
    const st3 = timelogTools.stop_timer!(run3, {}, { now: at(10, 25), newId: () => 'y' });
    assert.equal((st3.state!.routines[0]!.dailyLogs as any)['2026-12-07'].free, true, 'tracked with no planned length: ■ ticks (no plan to reach)');
}
ok('review fixes: steps never untick; ■ Undo safe on a done habit; tracked habit without a plan ticks on ■');


// D98/D103 streak: planned days in a row with any showing up
{
    const st0 = structuredClone(tracked);
    st0.routines[0]!.start = '2026-12-01';
    st0.routines[0]!.dailyLogs = { '2026-12-05': { hb: true }, '2026-12-06': { hb: true } } as any;
    st0.timeLogs = [{ id: 'x', date: '2026-12-07', start: '07:00', end: '07:10', habitId: 'hb' }] as any;
    assert.equal(streakOf(st0, 'hb', '2026-12-07'), 3, '5th, 6th ticked + 10 min on the 7th');
    assert.equal(streakOf(st0, 'hb', '2026-12-08'), 3, 'today not shown up yet: the run waits');
    assert.equal(streakOf(st0, 'hb', '2026-12-09'), 0, 'a planned day with nothing (the 8th) ends it');
}
ok('D103 streak: showed up (tick or any minutes) on planned days; today waits; a missed day resets');

// ---------- ▶/■ timer (UX rule 2): one at a time, survives reload, stop = tick + linked entry ----------
let st = timelogTools.start_timer!(base, { habit: 'boxing' }, { now: at(7, 0) }).state!;
assert.deepEqual(st.timer, { habitId: 'hb', routineId: base.routines[0]!.id, start: at(7, 0).toISOString() });
assert.deepEqual(loadState(JSON.parse(JSON.stringify(st))).timer, st.timer, 'the running timer survives a reload (shared loader)');
assert.equal(loadState({ ...st, timer: { habitId: 7 } }).timer, undefined, 'a broken timer is dropped');
assert.throws(() => timelogTools.start_timer!(st, { habit: 'Dhikr' }, { now: at(7, 5) }), /Boxing timer is running/);
const stopped = timelogTools.stop_timer!(st, {}, { now: at(7, 52), newId: () => 'tt' });
st = stopped.state!;
assert.equal(st.timer, undefined);
assert.deepEqual(st.timeLogs, [{ id: 'tt', date: '2026-12-07', start: '07:00', end: '07:52', habitId: 'hb' }]);
assert.equal((st.routines[0]!.dailyLogs as any)['2026-12-07'].hb, true, 'stop ticks the habit on the day it started');
assert.match(String((stopped.result as any).message), /Boxing.*52 min/);
const quick = timelogTools.stop_timer!(timelogTools.start_timer!(base, { habit: 'Boxing' }, { now: at(9, 0) }).state!, {}, { now: at(9, 0) });
assert.equal(quick.state!.timeLogs.length, 0, 'under a minute: nothing saved');
assert.equal(quick.state!.timer, undefined);
const forgot = timelogTools.stop_timer!(timelogTools.start_timer!(base, { habit: 'Boxing' }, { now: at(9, 0) }).state!, {}, { now: at(10, 0, 9) });
assert.equal(forgot.state!.timeLogs.length, 0, 'a timer left running over a day saves nothing (never invent data)');
assert.match(String((forgot.result as any).message), /over a day/);
assert.throws(() => timelogTools.stop_timer!(base, {}, {}), /No timer is running/);
// review fix: the routine was switched while the timer ran: tick the routine that has the habit
{
    const two = { ...base, routines: [...base.routines, { ...base.routines[0]!, id: 'other', habits: [] }] } as any;
    const running = timelogTools.start_timer!(two, { habit: 'Boxing' }, { now: at(7, 0) }).state!;
    const out = timelogTools.stop_timer!({ ...running, activeRoutineId: 'other' }, {}, { now: at(7, 30), newId: () => 'sw' });
    assert.equal((out.state!.routines[0]!.dailyLogs as any)['2026-12-07'].hb, true, 'ticked in the routine that holds the habit');
    assert.equal((out.state!.routines[1]!.dailyLogs as any)?.['2026-12-07'], undefined, 'nothing written to the active routine');
    assert.match(String((out.result as any).message), /^Boxing/);
}
// review note 1: the timer remembers its routine; a duplicated routine shares habit ids, so "the routine that has the habit" is not enough
{
    const a = base.routines[0]!;
    const copy = { ...a, id: 'copy', habits: (a.habits as any[]).map((h) => (h.id === 'hb' ? { ...h, name: 'Sparring' } : h)) };
    const two = { ...base, routines: [copy, a] } as any;
    const running = timelogTools.start_timer!(two, { habit: 'Boxing' }, { now: at(7, 0) }).state!;
    const switched = { ...running, activeRoutineId: 'copy' };
    assert.equal(runningTimer(switched)?.habit?.name, 'Boxing', 'pill name comes from the routine the timer started in');
    assert.throws(() => timelogTools.start_timer!(switched, { habit: 'Dhikr' }, { now: at(7, 5) }), /Boxing timer is running/);
    const out = timelogTools.stop_timer!(switched, {}, { now: at(7, 30), newId: () => 'rt' });
    assert.equal((out.state!.routines[1]!.dailyLogs as any)['2026-12-07'].hb, true, 'ticked in the routine the timer started in');
    assert.equal((out.state!.routines[0]!.dailyLogs as any)?.['2026-12-07'], undefined, 'the copy is untouched');
    assert.match(String((out.result as any).message), /^Boxing/);
}
// review: a recorded routine that no longer holds the habit (or is gone) falls back to the routine that has it
assert.equal(runningTimer({ ...base, timer: { habitId: 'hb', routineId: 'gone', start: at(7, 0).toISOString() } } as any)?.habit?.name, 'Boxing');
assert.equal(runningTimer({ ...base, timer: { habitId: 'nope', routineId: base.routines[0]!.id, start: at(7, 0).toISOString() } } as any)?.habit, undefined, 'a removed habit: no habit, nothing invented');
ok('timer: start stored in state, one at a time, stop = tick + linked entry, <1 min or >1 day saves nothing');

// ---------- planned vs actual (UX rule 4): per day (D97), quiet until 3 timed days, flagged only when off by >20% ----------
let pv = base;
for (const [d, s0, e0] of [['2026-12-01', '07:00', '07:50'], ['2026-12-03', '07:00', '07:45']] as const) pv = timelogTools.add_timelog!(pv, { habit: 'Boxing', date: d, start: s0, end: e0 }).state!;
assert.equal(habitPlannedVsActual(pv, 'hb', '2026-12-07').enoughData, false);
pv = timelogTools.add_timelog!(pv, { habit: 'Boxing', date: '2026-12-05', start: '07:00', end: '07:40' }).state!;
let pva = habitPlannedVsActual(pv, 'hb', '2026-12-07');
assert.deepEqual([pva.plannedMinutes, pva.actualAvgMinutes, pva.enoughData, pva.offBy], [60, 45, true, true], '45 vs 60 is off by 25%');
{   // two sessions on one day count as one 60 min day, not two short sessions
    const split = timelogTools.add_timelog!(timelogTools.add_timelog!(pv, { habit: 'Boxing', date: '2026-12-02', start: '07:00', end: '07:30' }).state!, { habit: 'Boxing', date: '2026-12-02', start: '18:00', end: '18:30' }).state!;
    assert.equal(habitPlannedVsActual(split, 'hb', '2026-12-07').days, 4);
}
pv = timelogTools.add_timelog!(pv, { habit: 'Boxing', date: '2026-12-06', start: '07:00', end: '08:20' }).state!;
pva = habitPlannedVsActual(pv, 'hb', '2026-12-07');
assert.deepEqual([pva.actualAvgMinutes, pva.offBy], [54, false], 'within 20%: shown quietly');
// review note 3: a habit card selects only a number (planned) and the time list, never the whole state
assert.equal(plannedMinutes(pv, 'hb'), 60);
assert.deepEqual(plannedVsActual(60, pv.timeLogs, 'hb', '2026-12-07'), pva, 'the card computes from planned minutes + timeLogs alone');
ok('planned vs actual: per day, needs 3 timed days; offBy only past 20%');

// ---------- edit from the tab: a habit link can be cleared (the entry becomes free text) ----------
const hl = timelogTools.add_timelog!(base, { habit: 'Boxing', start: '07:00', end: '08:00', date: '2026-12-07' });
const freed = timelogTools.edit_timelog!(hl.state!, { id: (hl.result as any).entry.id, habitId: '', note: 'Sparring' }).state!.timeLogs[0]!;
assert.deepEqual([freed.habitId, freed.note], [undefined, 'Sparring']);
ok('edit: habitId "" clears the link');

// ---------- a minutes counter shows linked ranges without adding them to its count ----------
const linked = [{ id: 'a', date: '2026-12-07', start: '12:00', end: '12:30', counterId: 'c1' }, { id: 'b', date: '2026-12-06', start: '12:00', end: '12:10', counterId: 'c1' }, { id: 'c', date: '2026-12-07', start: '13:00', end: '13:20' }];
assert.equal(linkedMinutes(linked, 'c1', '2026-12-07', '2026-12-07'), 30);
assert.equal(linkedMinutes(linked, 'c1', '2026-12-06', '2026-12-07'), 40);
ok('counter: linked minutes per period');

// D106: Track time without "Tick it for me when the time is done" logs minutes and never ticks (push-ups: the count is the goal)
{
    let pu: any = tracked;
    for (const [a, b] of [['06:00', '06:15'], ['12:00', '12:15'], ['18:00', '18:15']]) pu = timelogTools.add_timelog!(pu, { habit: 'Push-ups 100', start: a, end: b, date: '2026-12-07' }).state!;
    assert.equal(minutesOn(pu, 'pu', '2026-12-07'), 45, 'minutes add up');
    assert.notEqual((pu.routines[0]!.dailyLogs as any)?.['2026-12-07']?.pu, true, '45 of 45 minutes: not ticked, he ticks it');
    const run = timelogTools.start_timer!(tracked, { habit: 'Push-ups 100' }, { now: at(7, 0) }).state!;
    const stop = timelogTools.stop_timer!(run, {}, { now: at(7, 50), newId: () => 'p' });
    assert.notEqual((stop.state!.routines[0]!.dailyLogs as any)?.['2026-12-07']?.pu, true, '■ logs the time, no tick');
}
ok('D106 Track time alone never ticks; "Tick it for me when the time is done" ticks at the plan');

console.log(`\nverify-timelog: ${passedCount()} checks passed`);

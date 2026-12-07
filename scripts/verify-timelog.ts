// Timelog (audit Phase 3.1): one shared list of deliberate time entries, minutes always derived from start/end.
// Pure checks on src/utils/timeLog.ts, no data file. Run: pnpm test:timelog
import assert from 'node:assert/strict';
import { ok, passedCount } from './_harness.ts';
import { addTimeEntry, editTimeEntry, deleteTimeEntry, minutesOf, summarizeTime, timeEntriesCsv, migrateRoutineTimeLogs, rangeEndingAt, howLongChoices, linkedMinutes } from '../src/utils/timeLog.ts';
import { timelogTools, habitPlannedVsActual, shouldAskHowLong, runningTimer, plannedMinutes, plannedVsActual } from '../src/tools/timelog.ts';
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
assert.deepEqual(howLongChoices(30), [30, 45, 60], 'planned first, no duplicate');
assert.deepEqual(howLongChoices(90), [90, 30, 45]);
assert.deepEqual(howLongChoices(0), [30, 45, 60], 'no planned time: common lengths');
ok('how long: chips planned-first; a picked length ends now (overnight handled)');

// ---------- state for the tools: one routine with Boxing (60m) and Dhikr (5m) ----------
const base = createDefaultState();
base.routines[0]!.habits = [{ id: 'hb', name: 'Boxing', time: '60' }, { id: 'hd', name: 'Dhikr', time: '5' }] as any;
const at = (h: number, m: number, d = 7) => new Date(2026, 11, d, h, m);

assert.equal(shouldAskHowLong(base, 'hb', '2026-12-07', '2026-12-07'), true);
assert.equal(shouldAskHowLong(base, 'hd', '2026-12-07', '2026-12-07'), false, 'habits of 5 min or less: never asked');
assert.equal(shouldAskHowLong(base, 'hb', '2026-12-06', '2026-12-07'), false, 'a past day: "ends now" would be invented');
assert.equal(shouldAskHowLong({ ...base, settings: { ...base.settings, askHowLong: false } }, 'hb', '2026-12-07', '2026-12-07'), false, 'setting off');
const logged = timelogTools.add_timelog!(base, { habit: 'Boxing', start: '07:00', end: '08:00', date: '2026-12-07' }).state!;
assert.equal(shouldAskHowLong(logged, 'hb', '2026-12-07', '2026-12-07'), false, 'already has a linked entry today');
ok('ask how long: on by default; off for short habits, past days, setting off, already logged');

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

// ---------- planned vs actual (UX rule 4): quiet until 3 sessions, flagged only when off by >20% ----------
let pv = base;
for (const [d, s0, e0] of [['2026-12-01', '07:00', '07:50'], ['2026-12-03', '07:00', '07:45']] as const) pv = timelogTools.add_timelog!(pv, { habit: 'Boxing', date: d, start: s0, end: e0 }).state!;
assert.equal(habitPlannedVsActual(pv, 'hb', '2026-12-07').enoughData, false);
pv = timelogTools.add_timelog!(pv, { habit: 'Boxing', date: '2026-12-05', start: '07:00', end: '07:40' }).state!;
let pva = habitPlannedVsActual(pv, 'hb', '2026-12-07');
assert.deepEqual([pva.plannedMinutes, pva.actualAvgMinutes, pva.enoughData, pva.offBy], [60, 45, true, true], '45 vs 60 is off by 25%');
pv = timelogTools.add_timelog!(pv, { habit: 'Boxing', date: '2026-12-06', start: '07:00', end: '08:20' }).state!;
pva = habitPlannedVsActual(pv, 'hb', '2026-12-07');
assert.deepEqual([pva.actualAvgMinutes, pva.offBy], [54, false], 'within 20%: shown quietly');
// review note 3: a habit card selects only a number (planned) and the time list, never the whole state
assert.equal(plannedMinutes(pv, 'hb'), 60);
assert.deepEqual(plannedVsActual(60, pv.timeLogs, 'hb', '2026-12-07'), pva, 'the card computes from planned minutes + timeLogs alone');
ok('planned vs actual: needs 3 sessions; offBy only past 20%');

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

console.log(`\nverify-timelog: ${passedCount()} checks passed`);

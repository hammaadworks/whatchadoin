// Timelog (audit Phase 3.1): one shared list of deliberate time entries, minutes always derived from start/end.
// Pure checks on src/utils/timeLog.ts, no data file. Run: pnpm test:timelog
import assert from 'node:assert/strict';
import { ok, passedCount } from './_harness.ts';
import { addTimeEntry, editTimeEntry, deleteTimeEntry, minutesOf, summarizeTime, timeEntriesCsv, migrateRoutineTimeLogs } from '../src/utils/timeLog.ts';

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
assert.equal(csv.split('\n')[0], 'date,start,end,minutes,client,project,billable,rate,amount,note');
assert.equal(csv.split('\n')[1], '2026-12-07,09:00,10:30,90,"A, ""B""",,yes,1000,1500,x');
ok('CSV: header, quoted fields, minutes and amount derived');

// ---------- migration of the old per-routine logs ----------
const migrated = migrateRoutineTimeLogs([{ id: 'r', timeLogs: { '2026-09-28': [], '2026-10-13': [{ id: 'tl-1', startTime: '07:00', endTime: '23:00', desc: 'Overslept Sleep', duration: 0 }] } }, { id: 'r2', timeLogs: { '2026-10-14': [{ id: 'tl-2', startTime: '12:00 PM', endTime: '1:30 PM', desc: '', tagGoalId: 'h1' }] } }]);
assert.deepEqual(migrated, [
    { id: 'tl-1', date: '2026-10-13', start: '07:00', end: '23:00', note: 'Overslept Sleep' },
    { id: 'tl-2', date: '2026-10-14', start: '12:00', end: '13:30', goalId: 'h1' },
]);
ok('migration: old {startTime,endTime,desc} per routine → one shared list, 12 h times converted');

console.log(`\nverify-timelog: ${passedCount()} checks passed`);

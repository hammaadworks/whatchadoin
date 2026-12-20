// Daily Gist checks (design log section 33). Run: pnpm test:gist
// Pure data checks plus validation/sync round trips; never touches the real planner file.
import assert from 'node:assert/strict';
import { fakeBrowser, ok, passedCount } from './_harness.ts';

fakeBrowser({ host: { read: async () => null, write: async () => {} } });

const gistMod = await import('../src/utils/dailyGist.ts');
const { buildDailyGist, setHabitDone, toggleGistHabit, milestoneKey, toggleMilestoneDone } = gistMod;
const { sanitizeRoutine } = await import('../src/utils.ts');
const { normalizeRemotePayload, granularUnionMerge } = await import('../src/sync.ts');
const { storageManager } = await import('../src/services/storageManager.ts');
const { createDefaultState } = await import('../src/types/schema.ts');


// 2026-12-05 is a Saturday; the routine started on Monday 2026-12-01.
const DATE = '2026-12-05';
const block = (id: string, habitId: string, startTime: number) => ({ id, habitId, startTime, duration: 10 });
const day = (extra: any[] = []) => ({ blocks: [block('b1', 'tahajjud', 280), block('b2', 'read', 600), ...extra] });
const { fillRoutine } = await import('../src/utils/templateBlocks.ts');
// blocks as the app holds them: stored slim, filled from their habit by the loader
const routine: any = fillRoutine({
    id: 'r', name: 'Trains', start: '2026-12-01', end: '2026-12-31',
    habits: [
        { id: 'read', name: 'Read', type: 'daily' },
        { id: 'tahajjud', name: 'Tahajjud', type: 'daily', carryOver: false },
        { id: 'journal', name: 'Journal', type: 'daily' },
        { id: 'fast', name: 'Saum Mon+Thu', type: 'weekly' },
        { id: 'money', name: 'Money Check (Sat)', type: 'weekly' },
        { id: 'dsa', name: 'DSA x3 (Mon)', type: 'weekly' },
        { id: 'gym', name: 'Gym', type: 'daily', targetDays: [1, 3] }
    ],
    templates: [
        { id: 'sun', name: 'Sun', ...day() },
        { id: 'mon', name: 'Mon', ...day([block('b3', 'dsa', 1140)]) },
        { id: 'sat', name: 'Sat', ...day([block('b4', 'money', 1140)]) }
    ],
    dayMapping: { Sunday: 'sun', Monday: 'mon', Tuesday: 'sun', Wednesday: 'sun', Thursday: 'sun', Friday: 'sun', Saturday: 'sat' },
    activeTemplateId: 'sun',
    dailyLogs: { '2026-12-02': { read: true }, [DATE]: { read: true } },
    journalHabitId: 'journal'
} as any, { life: [], money: [] });

// ---- 1. today's habits: schedule order, weekly days from templates/names, score ----
let g = buildDailyGist({ routine }, DATE);
assert.deepEqual(g.habits.map(h => h.id), ['journal', 'tahajjud', 'read', 'money'], 'unscheduled first (sometime today), then by start time; Mon-only, Mon+Thu and Mon/Wed habits hidden on Saturday');
assert.deepEqual(gistMod.habitDays(routine.habits[3], routine), [1, 4], 'day words in the name');
assert.deepEqual(gistMod.habitDays(routine.habits[5], routine), [1], 'weekday whose template schedules it');
assert.deepEqual(g.score, { done: 1, total: 4 });
assert.deepEqual(g.habits.map(h => [h.startTime, h.endTime]), [[null, null], [280, 290], [g.habits[2]!.startTime, g.habits[2]!.startTime! + 10], [g.habits[3]!.startTime, g.habits[3]!.startTime! + 10]], 'end = first block start + its duration');
ok('1 today: schedule order, weekly days (template, then name), score');

// ---- 2. tomorrow (Sunday): first block + day-specific habits ----
assert.deepEqual(g.tomorrow.firstBlock, { name: 'Tahajjud', startTime: 280 });
assert.deepEqual(g.tomorrow.special, []);
assert.deepEqual(buildDailyGist({ routine }, '2026-12-09').tomorrow.special, ['Saum Mon+Thu'], 'Wednesday -> Thursday');
assert.deepEqual(buildDailyGist({ routine }, '2026-12-06').tomorrow.special.sort(), ['DSA x3 (Mon)', 'Gym', 'Saum Mon+Thu']);
ok('2 tomorrow: first block and day-specific habits');

// ---- 3. carry-over until done; carryOver:false and weekly never carry ----
const carry = Object.fromEntries(g.carriedOver.map(c => [c.habitId, c.dates]));
assert.deepEqual(carry.read, ['2026-12-04', '2026-12-03', '2026-12-01'], 'every missed past date, newest first (12-02 was done)');
assert.equal(carry.tahajjud, undefined, 'carryOver:false is excluded');
assert.equal(carry.fast, undefined, 'weekly habits do not carry');
assert.deepEqual(carry.gym, ['2026-12-02'], 'only planned days carry');
ok('3 carry-over: all missed days until done; carryOver:false and weekly excluded');

// ---- 4. done late: stored distinctly, counts as done, undo works ----
const at = '2026-12-05T21:00:00';
const late = { ...routine, ...setHabitDone(routine, '2026-12-03', 'read', true, { late: true, at }) };
assert.equal(late.dailyLogs['2026-12-03'].read, true, 'counts as done for that date');
assert.equal(late.lateDone['2026-12-03'].read, at, 'marked late separately');
g = buildDailyGist({ routine: late }, DATE);
const readCarry = g.carriedOver.find(c => c.habitId === 'read')!;
assert.deepEqual([readCarry.dates, readCarry.lateToday], [['2026-12-04', '2026-12-01'], ['2026-12-03']]);
const undone = { ...late, ...setHabitDone(late, '2026-12-03', 'read', false) };
assert.equal(undone.dailyLogs['2026-12-03'].read, false);
assert.equal(undone.lateDone['2026-12-03'], undefined, 'undo clears the late mark');
const onTime = { ...routine, ...toggleGistHabit(routine, DATE, buildDailyGist({ routine }, DATE).habits.find(h => h.id === 'money')!) };
assert.equal(onTime.dailyLogs[DATE].money, true);
assert.equal(onTime.lateDone[DATE], undefined, 'an on-time tick is not late');
// a weekly habit ticked on two days (an agent, another device): one untick clears both, so the box really empties
const twice = { ...routine, dailyLogs: { ...routine.dailyLogs, '2026-12-04': { money: true }, [DATE]: { ...routine.dailyLogs[DATE], money: true } } };
const twiceHabit = buildDailyGist({ routine: twice }, DATE).habits.find(h => h.id === 'money')!;
assert.deepEqual(twiceHabit.doneDays, ['2026-12-04', DATE]);
const cleared = { ...twice, ...toggleGistHabit(twice, DATE, twiceHabit) };
assert.equal(buildDailyGist({ routine: cleared }, DATE).habits.find(h => h.id === 'money')!.done, false, 'untick clears every day this week');
ok('4 done late: lateDone[date][habit] + dailyLogs true; undo clears both');

// ---- 5. journal (section 38): entries append to one note per month, tick the journal habit; close day; milestones ----
const J = await import('../src/utils/journal.ts');
const nine = new Date(2026, 11, 5, 21, 14);
const e1 = J.journalEntry(DATE, 'built gist  \nshipped', nine);
assert.equal(e1, '### Sat 5 Dec · 9:14 pm\nbuilt gist\nshipped', 'heading with time, text kept, trailing spaces trimmed');
assert.equal(J.journalHeading('2027-01-01', new Date(2027, 0, 1, 0, 5)), '### Fri 1 Jan · 12:05 am');
assert.equal(J.journalEntry(DATE, 'x', nine, 'Trains'), '### Sat 5 Dec · 9:14 pm · Trains\nx', 'heading names the routine (one note for all routines)');
let memos = gistMod.appendJournalMemo([], DATE, e1, at);
assert.deepEqual(memos.map(m => [m.id, m.name, m.isLife]), [['journal-2026-12', 'Journal — December 2026', true]], 'creates the month memo as a life memo');
const e2 = J.journalEntry(DATE, 'second thought', new Date(2026, 11, 5, 22, 0));
memos = gistMod.appendJournalMemo(memos, DATE, e2, at);
assert.equal(memos.length, 1);
assert.equal(memos[0]!.content, `${J.JOURNAL_INTRO}\n\n${e1}\n\n${e2}\n`, 'new month memo starts with the raw-log note; a second entry is appended, nothing replaced');
memos = gistMod.appendJournalMemo(memos, '2027-01-01', J.journalEntry('2027-01-01', 'new year', nine), at);
assert.deepEqual(memos.map(m => m.name), ['Journal — December 2026', 'Journal — January 2027'], 'month rollover creates a new memo');
const userMemo = { id: 'u', name: 'Journal — December 2026', content: 'My notes\n\n\n', folderId: null };
assert.equal(gistMod.appendJournalMemo([userMemo], DATE, e2, at)[0]!.content, `My notes\n\n${e2}\n`, 'found by title; user text kept, one blank line between');
assert.equal(J.newJournalNote(e1), `---\nwhatchadoin-memo: [life]\n---\n${J.JOURNAL_INTRO}\n\n${e1}\n`, 'vault note: life memo (every routine) + raw-log note');
assert.match(J.JOURNAL_INTRO, /^> \[!info\] Raw log\n> .*keeps growing/);
const miss = J.missedEntry(DATE, nine, [{ name: 'DSA x3 (Mon)', start: 19 * 60 + 10, status: 'skipped', reason: 'tired' }, { name: 'Boxing 30m', start: 17 * 60 + 10, status: 'late', reason: 'phone' }]);
assert.equal(miss, '### Sat 5 Dec · 9:14 pm · What got in the way\n- DSA x3 (Mon) (7:10 pm): skipped, tired\n- Boxing 30m (5:10 pm): late, phone');
const withMiss = J.appendEntry(memos[0]!.content, miss);
assert.deepEqual([...J.missedNotedOn(withMiss, DATE)], ['DSA x3 (Mon)', 'Boxing 30m'], 'noted habits read back, names with brackets kept');
assert.equal(J.missedNotedOn(withMiss, '2026-12-06').size, 0, 'other days not counted');
const trainsMiss = J.appendEntry(withMiss, J.missedEntry(DATE, nine, [{ name: 'Hifz', start: 360, status: 'late', reason: 'slept' }], 'Trains'));
assert.deepEqual([...J.missedNotedOn(trainsMiss, DATE, 'Trains')], ['Hifz'], 'per routine: only that routine\'s notes count');
assert.deepEqual(J.entriesOn(memos[0]!.content, DATE), [e1, e2], 'entries of a day read back');
assert.deepEqual(J.entriesOn(memos[0]!.content, '2026-12-06'), []);
const j = { ...routine, ...gistMod.tickJournalHabit(routine, DATE) };
assert.equal(j.dailyLogs[DATE].journal, true, 'adding an entry ticks the journal habit');
assert.deepEqual(gistMod.tickJournalHabit({ ...routine, journalHabitId: undefined }, DATE), {}, 'no journal habit set: nothing ticked');
assert.equal(buildDailyGist({ routine }, DATE).journalNote, 'Journal — December 2026');
const ms = { '2026-12-01': '**@Goal** - **Old one**\n\n**[x] Done already**', [DATE]: '**Today**', '2026-12-10': '**Soon**', '2027-01-01': '**Far**' };
let mg = buildDailyGist({ routine, milestones: ms }, DATE).milestones;
assert.deepEqual([mg.due.map(m => m.title), mg.upcoming.map(m => m.title)], [['Old one', 'Today'], ['Soon']]);
const doneMap = toggleMilestoneDone({}, milestoneKey('2026-12-01', '**@Goal** - **Old one**'), at);
mg = buildDailyGist({ routine, milestones: ms, milestonesDone: doneMap }, DATE).milestones;
assert.deepEqual(mg.due.map(m => m.title), ['Today'], 'marked done via milestonesDone; the string is untouched');
{
    // One tick rule (setHabitsDone): untick clears the late mark and that day's step progress; other habits untouched.
    const r0: any = { ...routine, dailyLogs: { [DATE]: { read: true } }, lateDone: { [DATE]: { read: at, tahajjud: at } }, habitProgress: { [DATE]: { read: { current: 15, target: 15 }, money: { current: 5, target: 10 } } } };
    const r1: any = { ...r0, ...gistMod.setHabitsDone(r0, DATE, ['read'], false) };
    assert.equal(r1.dailyLogs[DATE].read, false);
    assert.deepEqual(Object.keys(r1.lateDone[DATE]), ['tahajjud'], 'untick clears only that habit\'s late mark');
    assert.deepEqual(Object.keys(r1.habitProgress[DATE]), ['money'], 'untick resets that habit\'s step progress');
    const r2: any = { ...r1, ...gistMod.setHabitsDone(r1, DATE, ['read', 'money'], true, { late: true, at }) };
    assert.deepEqual([r2.dailyLogs[DATE].read, r2.dailyLogs[DATE].money, r2.lateDone[DATE].money], [true, true, at], 'batch tick, late stamped');
    assert.deepEqual(gistMod.dropDayKey({ [DATE]: { a: 1 } }, DATE, 'a'), {}, 'empty day dropped');
}
{
    const L = await import('../src/utils/lookup.ts');
    const hs = [{ id: 'q', name: 'Quran reading' }, { id: 'r', name: 'Read' }];
    assert.equal(L.findByNameOrId(hs, null, 'read')!.id, 'r', 'exact name beats an earlier substring match');
    assert.equal(L.findByNameOrId(hs, null, 'quran')!.id, 'q', 'substring still works');
    assert.equal(L.indexByNameOrId(hs, 'q', 'read'), 0, 'id wins');
}
{
    // D74: a habit added mid-routine starts the day it was added (never "missed" before it existed).
    const late: any = { ...routine, start: '2026-12-01', habits: [{ id: 'nh', name: 'New habit', type: 'daily', startDate: DATE }] };
    assert.equal(gistMod.dueOn(late.habits[0], late, '2026-12-02'), false, 'not due before its startDate');
    assert.equal(gistMod.dueOn(late.habits[0], late, DATE), true, 'due from its startDate');
    assert.deepEqual(buildDailyGist({ routine: late }, new Date(new Date(DATE + 'T12:00:00').getTime() + 86400000).toISOString().slice(0, 10)).carriedOver.map((c: any) => c.dates), [[DATE]], 'only days since it started carry over');
}
ok('5 journal: entries append per month (memo + vault note format), ticks journalHabitId; milestones');

// ---- 6. new fields survive validation and sync ----
const withGist = { ...j, lateDone: late.lateDone, gistCounterIds: ['c1'], habits: routine.habits, timeLogs: {} };
assert.deepEqual(sanitizeRoutine(withGist), withGist, 'sanitizeRoutine keeps every gist field');
const state = { ...createDefaultState(), activeRoutineId: 'r', routines: [withGist], milestonesDone: doneMap };
const reloaded: any = normalizeRemotePayload(JSON.stringify(state));
assert.deepEqual([reloaded.milestonesDone, reloaded.routines[0].lateDone, reloaded.routines[0].habits[1].carryOver],
    [doneMap, withGist.lateDone, false]);
storageManager.setState(state as any, false);
assert.deepEqual((storageManager.getState() as any).milestonesDone, doneMap, 'storageManager validation keeps milestonesDone');
assert.equal((storageManager.getState().routines[0] as any).gistCounterIds[0], 'c1');
const remote: any = JSON.parse(JSON.stringify(state));
remote.routines[0].lateDone = { '2026-12-01': { read: at } };
remote.milestonesDone = { 'x#1': at };
const merged: any = granularUnionMerge(state as any, remote);
const mr = merged.routines[0];
assert.deepEqual(Object.keys(mr.lateDone).sort(), ['2026-12-01', '2026-12-03'], 'late marks union');
assert.deepEqual(Object.keys(merged.milestonesDone).sort(), [Object.keys(doneMap)[0], 'x#1'].sort(), 'milestonesDone unions');
ok('6 new fields survive sanitizeRoutine, normalizeRemotePayload, storageManager and granularUnionMerge');

// the running habit timer belongs to this device's state: a Gist pull keeps the local one and never revives a stopped one
const timer = { habitId: 'h1', start: '2026-12-07T09:00:00.000Z' };
assert.deepEqual((granularUnionMerge({ ...state, timer } as any, remote) as any).timer, timer, 'local running timer survives a merge');
assert.equal((granularUnionMerge(state as any, { ...remote, timer } as any) as any).timer, undefined, 'a timer stopped here is not revived by the remote copy');
ok('7 timer: local wins in the Gist merge');

// D120: a best/latest counter keeps the later entry (weigh-in) when both copies are in the same period; else as before
{
    const base = { id: 'w', name: 'Weight', cadence: 'weekly', targetCount: 80, createdAt: 1, measure: 'latest', lastActiveDate: '2026-12-20' };
    const mac = { ...base, todayCount: 82, entries: [82], entryAt: 1000 };
    const phone = { ...base, todayCount: 80, entries: [80], entryAt: 2000 };
    const m1: any = granularUnionMerge({ ...state, counters: [mac] } as any, { ...remote, counters: [phone] } as any);
    assert.deepEqual([m1.counters[0].todayCount, m1.counters[0].entries], [80, [80]], 'the later weigh-in (phone) wins on the Mac');
    const m2: any = granularUnionMerge({ ...state, counters: [phone] } as any, { ...remote, counters: [mac] } as any);
    assert.deepEqual([m2.counters[0].todayCount, m2.counters[0].entries], [80, [80]], 'and stays when the phone merges the older Mac copy');
    const lastWeek: any = granularUnionMerge({ ...state, counters: [mac] } as any, { ...remote, counters: [{ ...phone, lastActiveDate: '2026-12-13' }] } as any);
    assert.equal(lastWeek.counters[0].todayCount, 82, 'a copy from another period never wins');
    const sameWeek: any = granularUnionMerge({ ...state, counters: [mac] } as any, { ...remote, counters: [{ ...phone, lastActiveDate: '2026-12-21' }] } as any);
    assert.equal(sameWeek.counters[0].todayCount, 80, 'another day of the same week is the same period');
    const item = (v: number, at: number) => ({ ...base, measure: 'best', todayCount: v, entryAt: at, steps: [{ name: 'Pull-ups', target: 10, entries: [v] }] });
    const mi: any = granularUnionMerge({ ...state, counters: [item(8, 1)] } as any, { ...remote, counters: [item(9, 2)] } as any);
    assert.deepEqual(mi.counters[0].steps[0].entries, [9], 'item entries follow the later entry');
    const tally = (n: number, at: number) => ({ id: 't', name: 'Zikr', cadence: 'daily', targetCount: 100, createdAt: 1, todayCount: n, entryAt: at, lastActiveDate: '2026-12-20' });
    const tm: any = granularUnionMerge({ ...state, counters: [tally(40, 2)] } as any, { ...remote, counters: [tally(70, 1)] } as any);
    assert.equal(tm.counters[0].todayCount, 70, 'a tally keeps the larger count (taps on both devices)');
    const { recordCounterDelta: rec } = await import('../src/tools/counters.ts');
    const logged: any = rec({ ...base, todayCount: 0 } as any, 79, undefined, undefined, { today: '2026-12-20', now: new Date(2026, 11, 20, 9) });
    assert.equal(logged.entryAt, new Date(2026, 11, 20, 9).getTime(), 'logging a weigh-in stamps entryAt');
}
ok('7b D120 best/latest counters keep the later entry within one period; tallies and other periods merge as before');


// Life Areas: union by id, local wins per id (an import on a new device never drops the backup's areas)
{
    const areasOf = (m: any) => m.settings.lifeAreas.map((a: any) => `${a.id}:${a.name}:${a.color}`);
    const loc = { ...state, settings: { ...state.settings, lifeAreas: [{ id: 'a1', name: 'Fajr', color: '#00BFFF' }] } } as any;
    const rem = { ...remote, settings: { ...remote.settings, lifeAreas: [{ id: 'a1', name: 'Old', color: '#000000' }, { id: 'a2', name: 'Isha', color: '#6A4C93' }] } } as any;
    assert.deepEqual(areasOf(granularUnionMerge(loc, rem)), ['a1:Fajr:#00BFFF', 'a2:Isha:#6A4C93']);
    assert.deepEqual(areasOf(granularUnionMerge(state as any, rem)), ['a1:Old:#000000', 'a2:Isha:#6A4C93'], 'no local areas: the remote ones');
}
ok('8 life areas: union by id in the Gist/import merge, local wins');

// ---------- 8. journal for AI: parsed entries across months, @mentions resolved to ids at read time ----------
{
    const J = await import('../src/utils/journal.ts');
    const note = [
        '---', 'whatchadoin-memo: [life]', '---', J.JOURNAL_INTRO, '',
        '### Sun 6 Dec · 9:14 pm · Trains', 'Skipped @Boxing-30m again, too tired after @Focused-Work-4h.', 'Felt good about @Hajj-Mabroor. And @Someone-Else.', '',
        '### Mon 7 Dec · 10:02 pm · Trains · What got in the way',
        '- Boxing 30m (5:10 pm): skipped, tired', '- Maghrib Walk (6:00 pm): late, rain', ''
    ].join('\n');
    const known = [
        { id: 'hb', name: 'Boxing 30m', kind: 'habit' as const }, { id: 'hf', name: 'Focused Work 4h', kind: 'habit' as const },
        { id: 'hw', name: 'Maghrib Walk', kind: 'habit' as const }, { id: 'g1', name: 'Hajj Mabroor', kind: 'goal' as const }
    ];
    const entries = J.parseJournal(note, '2026-12', known);
    assert.deepEqual(entries.map(e => [e.date, e.time, e.routine]), [['2026-12-06', '21:14', 'Trains'], ['2026-12-07', '22:02', 'Trains']]);
    assert.equal(entries[0]!.text, 'Skipped @Boxing-30m again, too tired after @Focused-Work-4h.\nFelt good about @Hajj-Mabroor. And @Someone-Else.', 'text as written (human-readable)');
    assert.deepEqual(entries[0]!.mentions, [
        { name: 'Boxing 30m', id: 'hb', kind: 'habit' }, { name: 'Focused Work 4h', id: 'hf', kind: 'habit' },
        { name: 'Hajj Mabroor', id: 'g1', kind: 'goal' }, { name: 'Someone-Else' }
    ], 'mentions resolve to ids by current name; unknown ones stay names only (never guessed)');
    assert.deepEqual(entries[1]!.missed, [
        { habit: 'Boxing 30m', id: 'hb', time: '17:10', status: 'skipped', reason: 'tired' },
        { habit: 'Maghrib Walk', id: 'hw', time: '18:00', status: 'late', reason: 'rain' }
    ], '"what got in the way" lines become {habit, id, status, reason}');
    assert.equal(entries[1]!.text, '', 'a missed-only entry has no free text');
    assert.deepEqual(J.monthsBetween('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
    assert.throws(() => J.monthsBetween('2027-02', '2026-11'), /before/);
    assert.throws(() => J.monthsBetween('2020-01', '2026-12'), /24 months/);
    assert.deepEqual(J.parseJournal('', '2026-12', known), []);
    // round trip with the writers the app and MCP use, so the parser can never drift from the note format
    const at = new Date(2026, 11, 9, 7, 5);
    let written = J.newJournalNote(J.journalEntry('2026-12-09', 'Prayed @Boxing-30m? no: @Maghrib-Walk  ', at, 'Trains · Dec'));
    written = J.appendEntry(written, J.missedEntry('2026-12-09', at, [{ name: 'Boxing 30m', start: 1030, status: 'skipped', reason: 'guests, then tired' }], 'Trains · Dec'));
    const rt = J.parseJournal(written, '2026-12', known);
    assert.deepEqual(rt.map(e => [e.date, e.time, e.routine, e.text]), [['2026-12-09', '07:05', 'Trains   Dec', 'Prayed @Boxing-30m? no: @Maghrib-Walk'], ['2026-12-09', '07:05', 'Trains   Dec', '']]);
    assert.deepEqual(rt[0]!.mentions.map(m => m.id), ['hb', 'hw']);
    assert.deepEqual(rt[1]!.missed, [{ habit: 'Boxing 30m', id: 'hb', time: '17:10', status: 'skipped', reason: 'guests, then tired' }], 'a reason with commas stays whole');
}
ok('8 journal for AI: parseJournal (date, 24 h time, routine, text, mentions with ids, missed reasons), monthsBetween');

{
    // D88/D90/D92: what goes into "Other templates", and the chip it carries
    const { bundleOnTemplate, placementLabel, habitOnTemplate } = gistMod;
    const r: any = { ...routine, templates: [...routine.templates, { id: 'ram', name: 'Ramadan', blocks: [] }],
        habitBundles: [{ id: 'bx', name: 'Morning', items: [] }] };
    r.templates = r.templates.map((t: any) => t.id === 'sat' ? { ...t, blocks: [...t.blocks, { id: 'bb', isBundle: true, bundleId: 'bx', startTime: 300, duration: 20 }] } : t);
    assert.equal(bundleOnTemplate({ id: 'bx' }, r, 'sat'), true, 'a bundle placed on Sat belongs to Sat');
    assert.equal(bundleOnTemplate({ id: 'bx' }, r, 'sun'), false, 'not on a template it is not placed on');
    assert.equal(bundleOnTemplate({ id: 'bx' }, r, null), true, 'no template chosen: everything is today');
    assert.equal(placementLabel(r, tid => bundleOnTemplate({ id: 'bx' }, r, tid)), 'Sat');
    assert.equal(placementLabel(r, tid => habitOnTemplate({ id: 'z', name: 'Z', templateIds: ['ram'] } as any, r, tid)), 'Ramadan · on no day', 'a template no weekday uses');
    assert.equal(placementLabel(r, () => false), 'on no day');
    assert.equal(habitOnTemplate({ id: 'j', name: 'Journal' } as any, r, 'mon'), true, 'D92: no template = every day (never "unscheduled")');
}
ok('9 other templates: bundle placement (D90), chip text with "on no day" (D92)');

// ---- 10. one complete score: habits + the Gist's counters, today only (his ask 2026-12-09) ----
{
    const { todayYmd } = await import('../src/utils/localDate.ts');
    const { counterMetOn } = await import('../src/utils/counterModel.ts');
    const today = todayYmd();
    const ctr = (id: string, todayCount: number, extra: any = {}) => ({ id, name: id, cadence: 'daily', targetCount: 100, backlog: 0, todayCount, lastActiveDate: today, createdAt: 0, ...extra });
    const counters: any[] = [ctr('pushups', 100), ctr('zikr', 40), ctr('scroll', 2, { isNegative: true, targetCount: 5 }), ctr('weekly', 0, { cadence: 'weekly' })];
    assert.equal(counterMetOn(counters[0], today), true, 'reached the target');
    assert.equal(counterMetOn(counters[1], today), false, 'short of the target');
    assert.equal(counterMetOn(counters[2], today), true, 'a limit is met while under it');
    const base = buildDailyGist({ routine }, today);
    const withC = buildDailyGist({ routine, counters }, today);
    assert.deepEqual(withC.habitScore, base.score, 'the habit fold keeps habits only');
    assert.equal(withC.score.total, base.score.total + 3, 'the 3 daily counters join the score (weekly not pinned by default)');
    assert.equal(withC.score.done, base.score.done + 2, 'pushups and the limit are met');
    assert.deepEqual(buildDailyGist({ routine, counters }, DATE).score, buildDailyGist({ routine }, DATE).score, 'another day: counters do not score');
}
ok('10 complete score: habits + Gist counters today; limits met while under; habit fold unchanged');

// ---- 11. counter links in a description step (his design 2026-12-09) ----
{
    const { parseCounterLinks, resolveCounterLink, mapCounterLinks, counterLinkTag } = await import('../src/utils/counterLinks.ts');
    const face: any = { id: 'fz', name: 'Face Zikr', cadence: 'daily', targetCount: 10, stepOrder: 'any', steps: [{ name: 'SubhanAllah', target: 100 }, { name: 'La ilaha illa anta subhanaka (Yunus)', target: 100 }], backlog: 0, todayCount: 0, lastActiveDate: '', createdAt: 0 };
    const walk: any = { id: 'w', name: 'Walk', cadence: 'daily', targetCount: 10000, backlog: 0, todayCount: 0, lastActiveDate: '', createdAt: 0 };
    const step = '[[Fard Zikr]] +34 @Face-Zikr/SubhanAllah +100 @face-zikr/La-ilaha-illa-anta-subhanaka-(Yunus) +500 @Walk +5 @Nope';
    const links = parseCounterLinks(step);
    assert.deepEqual(links.map(l => l.amount), [34, 100, 500, 5]);
    // review fix: brackets and punctuation around a link are not part of the name; an item's own brackets are
    assert.deepEqual(parseCounterLinks('Isha (+34 @Face-Zikr/SubhanAllah), then +500 @Walk.').map(l => [l.counter, l.item, l.raw]),
        [['Face-Zikr', 'SubhanAllah', '+34 @Face-Zikr/SubhanAllah'], ['Walk', undefined, '+500 @Walk']]);
    assert.equal(mapCounterLinks('(+500 @Walk).', r => `<${r}>`), '(<+500 @Walk>).');
    assert.equal(counterLinkTag('Fajr/Isha Zikr'), '@Fajr-Isha-Zikr', 'a "/" in a name never reads as the item separator');
    assert.equal(resolveCounterLink(links[0]!, [face, walk])?.itemIndex, 0, 'item by name');
    assert.equal(resolveCounterLink(links[1]!, [face, walk])?.itemIndex, 1, 'case and hyphens ignored');
    assert.equal(resolveCounterLink(links[2]!, [face, walk])?.counterId, 'w', 'a counter without items');
    assert.equal(resolveCounterLink(links[3]!, [face, walk]), null, 'unknown name stays unresolved');
    const dots = { ...face, steps: [{ name: 'La ilaha illallahu wahdahu la sharika lah...', target: 100 }] };
    const dotLink = parseCounterLinks(`+100 ${counterLinkTag('Face Zikr', dots.steps[0]!.name)}`)[0]!;
    assert.equal(resolveCounterLink(dotLink, [dots])?.itemIndex, 0, 'an item name ending in "..." resolves from its own tag');
    assert.equal(parseCounterLinks('SubhanAllah x33 +34').length, 0, 'a bare +34 is not a link');
    assert.equal(parseCounterLinks('a+34 @Walk').length, 0, 'must start a word');
    assert.equal(mapCounterLinks('+1 @Walk and +1 @Walk', r => `[${r}]`), '[+1 @Walk] and [+1 @Walk]', 'one pass, each once');
    assert.equal(counterLinkTag('Face Zikr', 'La ilaha illa anta'), '@Face-Zikr/La-ilaha-illa-anta');
}
ok('11 counter links: +N @Counter/Item parsed, resolved by name (case/hyphens), unknown kept, one-pass rewrite');

// ---- 11b. bare "@Counter" shortcuts open a counter and never add (his ask 2026-12-10) ----
{
    const { parseCounterLinks, parseCounterGoLinks, mapCounterGoLinks, resolveCounterLink } = await import('../src/utils/counterLinks.ts');
    const walk: any = { id: 'w', name: 'Walk', cadence: 'daily', targetCount: 10000, backlog: 0, todayCount: 0, lastActiveDate: '', createdAt: 0 };
    const text = '1. [ ] Reps (@Walk) and +500 @Walk, mail a@b.com, https://x.com/@me';
    assert.deepEqual(parseCounterGoLinks(text).map(l => [l.counter, l.amount, l.raw]), [['Walk', 0, '@Walk']], 'only the bare one; "+500 @Walk", emails and URLs are not shortcuts');
    assert.deepEqual(parseCounterLinks('Go: @Walk').length, 0, 'a shortcut never adds');
    assert.equal(resolveCounterLink(parseCounterGoLinks('@walk')[0]!, [walk])?.counterId, 'w', 'resolved by name like a link');
    assert.equal(mapCounterGoLinks('(@Walk). +1 @Walk', r => `[${r}]`), '([@Walk]). +1 @Walk', 'punctuation stays outside; amount links untouched');
}
ok('11b counter shortcuts: bare @Counter opens, never adds, leaves +N links alone');

// ---- 12. the steps decide (his rule 2026-12-09) ----
{
    const { habitTools } = await import('../src/tools/habits.ts');
    const T = '2026-12-09', Y = '2026-12-08';
    const face: any = { id: 'fz', name: 'Face Zikr', cadence: 'daily', targetCount: 10, stepOrder: 'any', steps: [{ name: 'SubhanAllah', target: 100 }], backlog: 0, todayCount: 0, lastActiveDate: T, createdAt: 0 };
    const isha: any = { id: 'isha', name: 'Isha', type: 'daily', desc: '1. [ ] Isha fard\n2. [ ] [[Fard Zikr]] +34 @Face-Zikr/SubhanAllah' };
    const plain: any = { id: 'plain', name: 'Plain', type: 'daily' };
    let s: any = { ...createDefaultState(), counters: [face], activeRoutineId: 'r', routines: [{ id: 'r', name: 'R', start: '2026-12-01', habits: [isha, plain], templates: [], dayMapping: {}, dailyLogs: {} }] };
    const ctx = { today: T, now: new Date(2026, 11, 9, 20, 0) };
    const sub = (st: any) => st.counters[0].steps[0].done || 0;
    const done = (st: any, d = T, id = 'isha') => st.routines[0].dailyLogs?.[d]?.[id] === true;
    s = habitTools.toggle_habit_step(s, { habitId: 'isha', step: '2' }, ctx).state;
    assert.equal(sub(s), 34, 'a linked step adds its amount');
    assert.equal(done(s), false, 'one of two steps: the habit is not done');
    s = habitTools.toggle_habit_step(s, { habitId: 'isha', step: 'Isha fard' }, ctx).state;
    assert.equal(done(s), true, 'all steps ticked: the habit ticks itself');
    s = habitTools.toggle_habit_step(s, { habitId: 'isha', step: '1', completed: false }, ctx).state;
    assert.equal(done(s), false, 'unticking a step unticks the habit');
    assert.equal(sub(s), 34, 'the other step keeps its amount');
    s = habitTools.toggle_habit_log(s, { habitId: 'isha', completed: true }, ctx).state;
    assert.deepEqual(s.routines[0].descChecks[T].isha.length, 2, 'ticking the habit ticks every step');
    assert.equal(sub(s), 34, 'an already ticked step does not add twice');
    s = habitTools.toggle_habit_log(s, { habitId: 'isha', completed: false }, ctx).state;
    assert.equal(s.routines[0].descChecks?.[T]?.isha, undefined, 'unticking the habit clears its steps');
    assert.equal(sub(s), 0, 'and takes the amounts back');
    s = habitTools.toggle_habit_log(s, { habitId: 'plain', completed: true }, ctx).state;
    assert.equal(done(s, T, 'plain'), true, 'a habit without steps ticks as before');
    assert.throws(() => habitTools.toggle_habit_step(s, { habitId: 'plain', step: '1' }, ctx), /no steps/);
    // a missed day with one step done: only the open step carries over; finishing it late adds only its links
    const owed = (st: any) => st.counters.find((c: any) => c.name === 'Face Zikr').backlog;
    const owedAtStart = owed(s);
    s = habitTools.toggle_habit_step(s, { habitId: 'isha', step: '1', date: Y }, ctx).state;
    const carry = buildDailyGist({ routine: s.routines[0] }, T).carriedOver.find((c: any) => c.habitId === 'isha');
    assert.deepEqual(carry?.stepsLeft?.[Y], ['[[Fard Zikr]] +34 @Face-Zikr/SubhanAllah'], 'the open step is listed');
    const owedBefore = owed(s);
    s = habitTools.toggle_habit_log(s, { habitId: 'isha', date: Y, completed: true, late: true }, ctx).state;
    assert.equal(done(s, Y), true, 'done late');
    assert.ok(s.routines[0].lateDone?.[Y]?.isha, 'stamped late');
    // his pick 2026-12-09: a past day's tick counts for that day: what is owed drops, today's count is untouched
    assert.equal(owedBefore - owed(s), 34, 'only the open step counted, for that day');
    assert.equal(sub(s), 0, "today's count untouched");
    s = habitTools.toggle_habit_log(s, { habitId: 'isha', date: Y, completed: false }, ctx).state;
    assert.equal(owed(s), owedAtStart, 'unticking that day puts every step back on what is owed');
    assert.equal(sub(s), 0, "and never eats today's count");
    // Undo of a Gist untick passes the original late time back (D119)
    s = habitTools.toggle_habit_log(s, { habitId: 'isha', date: Y, completed: true, late: true, at: '2026-12-18T23:10:00.000Z' }, ctx).state;
    assert.equal(s.routines[0].lateDone?.[Y]?.isha, '2026-12-18T23:10:00.000Z', 'late mark keeps the time it was given');
}
ok('12 steps decide: all steps tick the habit, a habit tick ticks its steps, links move once, open steps carry over');

console.log(`\nverify-daily-gist: ${passedCount()} checks passed`);
process.exit(0);

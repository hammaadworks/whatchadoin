// Daily Gist checks (design log section 33). Run: pnpm test:gist
// Pure data checks plus validation/sync round trips; never touches the real planner file.
import assert from 'node:assert/strict';

// ---------- browser-side globals for storageManager/sync (in-memory only) ----------
const mem = new Map<string, string>();
(globalThis as any).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); }
};
(globalThis as any).window = {
    location: { hostname: 'plugin.invalid' },
    __WHATCHADOIN_HOST__: { read: async () => null, write: async () => {} },
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true
};
(globalThis as any).document = { addEventListener() {}, visibilityState: 'hidden' };
(globalThis as any).CustomEvent = class { constructor(public type: string, public init?: any) {} };

const gistMod = await import('../src/utils/dailyGist.ts');
const { buildDailyGist, setHabitDone, saveJournal, closeDay, toggleGistHabit, milestoneKey, toggleMilestoneDone } = gistMod;
const { sanitizeRoutine } = await import('../src/utils.ts');
const { normalizeRemotePayload, granularUnionMerge } = await import('../src/sync.ts');
const { storageManager } = await import('../src/services/storageManager.ts');
const { createDefaultState } = await import('../src/types/schema.ts');

let n = 0;
const ok = (label: string) => { n++; console.log(`   ok  ${label}`); };

// 2026-12-05 is a Saturday; the routine started on Monday 2026-12-01.
const DATE = '2026-12-05';
const block = (id: string, name: string, startTime: number) => ({ id, name, startTime, duration: 10 });
const day = (extra: any[] = []) => ({ blocks: [block('b1', 'Tahajjud', 280), block('b2', 'Read', 600), ...extra] });
const routine: any = {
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
        { id: 'mon', name: 'Mon', ...day([block('b3', 'DSA x3 (Mon)', 1140)]) },
        { id: 'sat', name: 'Sat', ...day([block('b4', 'Money Check (Sat)', 1140)]) }
    ],
    dayMapping: { Sunday: 'sun', Monday: 'mon', Tuesday: 'sun', Wednesday: 'sun', Thursday: 'sun', Friday: 'sun', Saturday: 'sat' },
    activeTemplateId: 'sun',
    dailyLogs: { '2026-12-02': { read: true }, [DATE]: { read: true } },
    journalHabitId: 'journal'
};

// ---- 1. today's habits: schedule order, weekly days from templates/names, score ----
let g = buildDailyGist({ routine }, DATE);
assert.deepEqual(g.habits.map(h => h.id), ['tahajjud', 'read', 'money', 'journal'], 'scheduled by start time, unscheduled after; Mon-only, Mon+Thu and Mon/Wed habits hidden on Saturday');
assert.deepEqual(gistMod.habitDays(routine.habits[3], routine), [1, 4], 'day words in the name');
assert.deepEqual(gistMod.habitDays(routine.habits[5], routine), [1], 'weekday whose template schedules it');
assert.deepEqual(g.score, { done: 1, total: 4 });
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
ok('4 done late: lateDone[date][habit] + dailyLogs true; undo clears both');

// ---- 5. journal: one memo per month, ticks the journal habit; close day; milestones ----
let saved = saveJournal(routine, [], DATE, { did: 'built gist', win: 'shipped', lesson: '' }, at);
const j = { ...routine, ...saved.routine };
assert.equal(j.dailyLogs[DATE].journal, true, 'saving ticks the journal habit');
assert.deepEqual(saved.memos.map(m => [m.id, m.name, m.isLife]), [['journal-2026-12', 'Journal — December 2026', false]], 'creates the month memo');
assert.equal(saved.memos[0]!.content, '### Sat 5 Dec\n- Did: built gist\n- Win: shipped\n- Lesson:\n', 'block format');
let memos = saveJournal(routine, saved.memos, '2026-12-03', { did: 'earlier', win: '', lesson: 'two\nlines' }, at).memos;
memos = saveJournal(routine, memos, '2026-12-07', { did: 'later', win: '', lesson: '' }, at).memos;
assert.deepEqual(memos[0]!.content.match(/^### .*/gm), ['### Thu 3 Dec', '### Sat 5 Dec', '### Mon 7 Dec'], 'appended, days in date order');
memos = saveJournal(routine, memos, DATE, { did: 'redone', win: '', lesson: '' }, at).memos;
assert.equal(memos.length, 1);
assert.equal(memos[0]!.content.match(/^### Sat 5 Dec/gm)!.length, 1, 'same date replaces its block');
assert.deepEqual(buildDailyGist({ routine, memos }, DATE).journal, { did: 'redone', win: '', lesson: '' }, 'gist prefills from the memo');
assert.deepEqual(gistMod.readJournal(memos, routine, '2026-12-03'), { did: 'earlier', win: '', lesson: 'two\nlines' }, 'multi-line field reads back');
memos = saveJournal(routine, memos, '2027-01-01', { did: 'new year', win: '', lesson: '' }, at).memos;
assert.deepEqual(memos.map(m => m.name), ['Journal — December 2026', 'Journal — January 2027'], 'month rollover creates a new memo');
const userMemo = { id: 'u', name: 'Journal — December 2026', content: 'My notes\n', folderId: null };
assert.equal(saveJournal(routine, [userMemo], DATE, { did: 'x', win: '', lesson: '' }, at).memos[0]!.content, 'My notes\n\n### Sat 5 Dec\n- Did: x\n- Win:\n- Lesson:\n', 'found by title; text above the days kept');
const legacy = { ...routine, journal: { '2026-12-02': { did: 'old', win: 'w', lesson: '', savedAt: at } } };
assert.deepEqual(buildDailyGist({ routine: legacy }, '2026-12-02').journal, { did: 'old', win: 'w', lesson: '' }, 'legacy entry still reads');
saved = saveJournal(legacy, [], DATE, { did: 'now', win: '', lesson: '' }, at);
assert.ok('journal' in saved.routine && saved.routine.journal === undefined, 'routine.journal is dropped');
assert.deepEqual(saved.memos[0]!.content.match(/^### .*/gm), ['### Wed 2 Dec', '### Sat 5 Dec'], 'legacy entries migrate into the memo');
assert.equal(gistMod.migrateJournal(routine, []), null, 'nothing to migrate');
assert.equal(saveJournal({ ...routine, journalHabitId: undefined }, [], DATE, { did: 'x', win: '', lesson: '' }).routine.dailyLogs, undefined, 'no journal habit set: nothing ticked');
const closed = { ...j, ...closeDay(j, DATE, { done: 2, total: 5 }, at) };
assert.deepEqual(buildDailyGist({ routine: closed }, DATE).closed, { at, done: 2, total: 5 });
const ms = { '2026-12-01': '**@Goal** - **Old one**\n\n**[x] Done already**', [DATE]: '**Today**', '2026-12-10': '**Soon**', '2027-01-01': '**Far**' };
let mg = buildDailyGist({ routine, milestones: ms }, DATE).milestones;
assert.deepEqual([mg.due.map(m => m.title), mg.upcoming.map(m => m.title)], [['Old one', 'Today'], ['Soon']]);
const doneMap = toggleMilestoneDone({}, milestoneKey('2026-12-01', '**@Goal** - **Old one**'), at);
mg = buildDailyGist({ routine, milestones: ms, milestonesDone: doneMap }, DATE).milestones;
assert.deepEqual(mg.due.map(m => m.title), ['Today'], 'marked done via milestonesDone; the string is untouched');
ok('5 journal: monthly memo append/replace/order/rollover/prefill/migrate, ticks journalHabitId; close day; milestones');

// ---- 6. new fields survive validation and sync ----
const withGist = { ...closed, lateDone: late.lateDone, gistCounterIds: ['c1'], habits: routine.habits, timeLogs: {} };
assert.deepEqual(sanitizeRoutine(withGist), withGist, 'sanitizeRoutine keeps every gist field');
const state = { ...createDefaultState(), activeRoutineId: 'r', routines: [withGist], milestonesDone: doneMap };
const reloaded: any = normalizeRemotePayload(JSON.stringify(state));
assert.deepEqual([reloaded.milestonesDone, reloaded.routines[0].lateDone, reloaded.routines[0].closedDays, reloaded.routines[0].habits[1].carryOver],
    [doneMap, withGist.lateDone, withGist.closedDays, false]);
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
assert.deepEqual(mr.closedDays, withGist.closedDays);
ok('6 new fields survive sanitizeRoutine, normalizeRemotePayload, storageManager and granularUnionMerge');

console.log(`\nverify-daily-gist: ${n} checks passed`);
process.exit(0);

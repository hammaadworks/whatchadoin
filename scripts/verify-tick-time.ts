// D150: every habit tick saves when it was ticked (routine.doneAt[date][habitId] = ISO). Each tick path is driven through
// the tool it really calls (the app's buttons send these exact inputs through runTool), plus Undo, sync, load and readers.
// Run: pnpm test:tick-time
import assert from 'node:assert/strict';
import { fakeBrowser, ok, passedCount } from './_harness.ts';

fakeBrowser({ host: { read: async () => null, write: async () => {} } });
const { createDefaultState, loadState } = await import('../src/utils/loadState.ts');
const { sharedTools } = await import('../src/tools/index.ts');
const { journalTools } = await import('../src/tools/journal.ts');
const { granularUnionMerge } = await import('../src/sync.ts');
const { diffState, revertChanges } = await import('../src/features/ai/stateUndo.ts');
const { plannerSummary } = await import('../src/features/ai/agentContext.ts');
const { publicState } = await import('../src/utils/publicState.ts');
const { retickInputs, NO_TIME } = await import('../src/utils/dailyGist.ts');

const D = '2026-12-24';
const at = (h: number, m: number, d = 24) => new Date(2026, 11, d, h, m);
const iso = (h: number, m: number, d = 24) => at(h, m, d).toISOString();
const ctxAt = (h: number, m: number) => ({ today: D, now: at(h, m), newId: () => `id-${h}-${m}` });
const run = (name: string, s: any, i: any, ctx: any = ctxAt(7, 0)) => (sharedTools as any)[name](s, i, ctx);
const r0 = (s: any) => s.routines[0];
const doneAt = (s: any, id: string, d = D) => r0(s).doneAt?.[d]?.[id];

function fresh() {
    const s: any = createDefaultState();
    Object.assign(r0(s), {
        start: '2026-12-01',
        habits: [
            { id: 'fajr', name: 'Fajr', duration: 10 },
            { id: 'read', name: 'Read', duration: 15 },
            { id: 'walk', name: 'Walk', duration: 20, desc: '1. [ ] Shoes\n2. [ ] Out' },
            { id: 'box', name: 'Boxing', duration: 60 },
            { id: 'lld', name: 'LLD', duration: 30, trackTime: true, autoDone: true },
            { id: 'jr', name: 'Journal', duration: 5 }
        ],
        habitBundles: [{ id: 'bun', name: 'Morning', items: [{ id: 'i1', habitId: 'fajr', name: 'Fajr' }, { id: 'i2', habitId: 'read', name: 'Read' }] }],
        journalHabitId: 'jr'
    });
    return s;
}

// ---------- list / Gist / island: toggle_habit_log (HabitList, DailyGist, NowIsland send this) ----------
{
    let s = fresh();
    s = run('toggle_habit_log', s, { habitId: 'fajr', date: D, completed: true }, ctxAt(5, 10)).state;
    assert.equal(doneAt(s, 'fajr'), iso(5, 10), 'a tick stores when it was ticked');
    s = run('toggle_habit_log', s, { habitId: 'fajr', date: D, completed: true }, ctxAt(9, 0)).state;
    assert.equal(doneAt(s, 'fajr'), iso(5, 10), 'a repeated tick keeps the first time');
    s = run('toggle_habit_log', s, { name: 'Fajr', date: D }, ctxAt(9, 5)).state; // flip = untick
    assert.equal(r0(s).dailyLogs[D].fajr, false);
    assert.equal(r0(s).doneAt[D], undefined, 'an untick removes it; the empty day goes');
    // an old file: done before D150 (no time); a repeated tick never invents one
    const old = fresh();
    r0(old).dailyLogs = { [D]: { read: true } };
    const again = run('toggle_habit_log', old, { habitId: 'read', date: D, completed: true }, ctxAt(10, 0)).state;
    assert.equal(doneAt(again ?? old, 'read'), undefined, 'already done without a time: none is made up');
}
ok('list/Gist/island tick stores the time; repeated tick keeps the first; untick removes it (empty day dropped); old ticks get no invented time');

// ---------- backfill: another date stores now; a late Gist tick stamps lateDone and doneAt alike ----------
{
    let s = fresh();
    s = run('toggle_habit_log', s, { habitId: 'read', date: '2026-12-20', completed: true }, ctxAt(21, 0)).state;
    assert.equal(doneAt(s, 'read', '2026-12-20'), iso(21, 0), 'a backfilled tick records when it was marked (D150)');
    s = run('toggle_habit_log', s, { habitId: 'box', date: '2026-12-22', completed: true, late: true }, ctxAt(21, 5)).state;
    assert.deepEqual([doneAt(s, 'box', '2026-12-22'), r0(s).lateDone['2026-12-22'].box], [iso(21, 5), iso(21, 5)]);
}
ok('backfill for another date stores now; a late tick stamps lateDone and doneAt with the same time');

// ---------- Undo (the toasts): an untick's Undo puts the first time back (DailyGist tickHabit/tickLate, HabitsPane, HabitList send `at`) ----------
{
    let s = fresh();
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: true }, ctxAt(6, 30)).state;
    const was = doneAt(s, 'read');
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: false }, ctxAt(8, 0)).state;
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: true, at: was }, ctxAt(8, 1)).state;
    assert.equal(doneAt(s, 'read'), iso(6, 30), 'Undo of an untick restores the original time, not the Undo time');
    // late: the Undo of a late untick restores both marks
    s = run('toggle_habit_log', s, { habitId: 'box', date: '2026-12-22', completed: true, late: true }, ctxAt(21, 0)).state;
    s = run('toggle_habit_log', s, { habitId: 'box', date: '2026-12-22', completed: false, late: true }, ctxAt(21, 2)).state;
    assert.equal(r0(s).lateDone['2026-12-22'], undefined);
    s = run('toggle_habit_log', s, { habitId: 'box', date: '2026-12-22', completed: true, late: true, at: iso(21, 0) }, ctxAt(21, 3)).state;
    assert.deepEqual([doneAt(s, 'box', '2026-12-22'), r0(s).lateDone['2026-12-22'].box], [iso(21, 0), iso(21, 0)]);
    // junk `at` is ignored (now is stored); an untick never stores one
    s = run('toggle_habit_log', s, { habitId: 'fajr', date: D, completed: true, at: '12' }, ctxAt(9, 9)).state;
    assert.equal(doneAt(s, 'fajr'), iso(9, 9), 'a bad `at` falls back to now');
}
ok('toast Undo puts back the first time (plain and late); a bad `at` is ignored');

// ---------- bundle: toggle_habit_bundle (HabitsPane) and its Undo ----------
{
    let s = fresh();
    s = run('toggle_habit_log', s, { habitId: 'fajr', date: D, completed: true }, ctxAt(5, 0)).state;
    s = run('toggle_habit_bundle', s, { bundleId: 'bun', date: D, completed: true }, ctxAt(7, 15)).state;
    assert.deepEqual([doneAt(s, 'fajr'), doneAt(s, 'read')], [iso(5, 0), iso(7, 15)], 'the bundle stamps what it ticked; Fajr keeps its own time');
    const before = [{ habitId: 'fajr', done: true, at: doneAt(s, 'fajr') }, { habitId: 'read', done: true, at: doneAt(s, 'read') }];
    s = run('toggle_habit_bundle', s, { bundleId: 'bun', date: D, completed: false }, ctxAt(8, 0)).state;
    assert.equal(r0(s).doneAt[D], undefined, 'bundle untick removes both');
    for (const b of before) s = run('toggle_habit_log', s, { habitId: b.habitId, date: D, completed: b.done, at: b.at }, ctxAt(8, 1)).state;
    assert.deepEqual([doneAt(s, 'fajr'), doneAt(s, 'read')], [iso(5, 0), iso(7, 15)], 'bundle Undo restores each time');
}
ok('bundle tick stamps each habit it ticks; untick removes; Undo restores each time');

// ---------- steps: toggle_habit_step (HabitInfoModal, whatchadoin_ai Talk) ----------
{
    let s = fresh();
    s = run('toggle_habit_step', s, { habitId: 'walk', step: '1', date: D }, ctxAt(17, 0)).state;
    assert.equal(doneAt(s, 'walk'), undefined, 'one step of two: not done, no time');
    s = run('toggle_habit_step', s, { habitId: 'walk', step: 'Out', date: D }, ctxAt(17, 20)).state;
    assert.equal(doneAt(s, 'walk'), iso(17, 20), 'the last step completes the habit: its time');
    s = run('toggle_habit_step', s, { habitId: 'walk', step: 'Out', date: D }, ctxAt(17, 25)).state;
    assert.equal(doneAt(s, 'walk'), undefined, 'unticking a step unticks the habit and its time');
}
ok('steps: completing the last step stores the time; unticking a step removes it');

// ---------- ■ timer and auto-tick (D97/D106), +5m/+15m, auto_fill_habit ----------
{
    let s = fresh();
    s = run('start_timer', s, { habit: 'Boxing' }, ctxAt(18, 0)).state;
    const stop = run('stop_timer', s, {}, ctxAt(18, 40));
    assert.equal(stop.result.ticked, true);
    assert.equal(doneAt(stop.state, 'box'), iso(18, 40), '■ ticks with the time it stopped');
    // HabitTimer's Undo: delete the entry, then untick
    const undone = run('toggle_habit_log', stop.state, { habitId: 'box', date: D, completed: false }, ctxAt(18, 41)).state;
    assert.equal(doneAt(undone, 'box'), undefined);
    // a tracked autoDone habit ticks itself when logged minutes reach the plan (add_timelog -> tickIfComplete)
    const logged = run('add_timelog', fresh(), { habit: 'LLD', start: '09:00', end: '09:30', date: D }, ctxAt(9, 31));
    assert.equal(logged.result.ticked, true);
    assert.equal(doneAt(logged.state, 'lld'), iso(9, 31), 'auto-tick stores when it ticked');
    // +15m steps (log_partial_progress) that complete it
    let p = run('log_partial_progress', fresh(), { habitId: 'lld', progressAmount: 15, date: D }, ctxAt(10, 0)).state;
    assert.equal(doneAt(p, 'lld'), undefined, '15 / 30: not done');
    p = run('log_partial_progress', p, { habitId: 'lld', progressAmount: 15, date: D }, ctxAt(10, 20)).state;
    assert.equal(doneAt(p, 'lld'), iso(10, 20), 'the step that completes it stores the time');
    p = run('log_partial_progress', p, { habitId: 'lld', progressAmount: 5, date: D }, ctxAt(11, 0)).state;
    assert.equal(doneAt(p, 'lld'), iso(10, 20), 'more minutes on a done habit keep the first time');
    // auto_fill_habit: a backfill stores now on the day it filled
    const filled = run('auto_fill_habit', fresh(), { habitName: 'read', durationMinutes: 0 }, ctxAt(22, 0)).state;
    assert.equal(doneAt(filled, 'read', '2026-12-01'), iso(22, 0), 'auto_fill completes the oldest open day, stamped now');
}
ok('■ stop, auto-tick at the planned length, +5m/+15m completion and auto_fill each store a time; ■ Undo removes it');

// ---------- journal entry ticks the journal habit (add_journal_entry -> tickHabits) ----------
{
    const s = fresh();
    const store = { read: async () => ({ months: [], days: [] }), target: async () => 'J.md', append: async () => ({ note: 'J.md' }) };
    const out = await journalTools.add_journal_entry({ store, get: () => s } as any, { text: 'calm day' }, ctxAt(22, 30));
    assert.equal(doneAt(out.state, 'jr'), iso(22, 30));
}
ok('a journal entry ticks the journal habit with its time');

// ---------- planned splits: per-block keys (HabitList setInstances / setMasterDone) ----------
{
    let s = fresh();
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: false, instances: { instance_b1: true, instance_b2: false } }, ctxAt(6, 0)).state;
    assert.deepEqual([doneAt(s, 'instance_b1'), doneAt(s, 'read')], [iso(6, 0), undefined], 'one block of two: the block keeps its time, the habit is not done');
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: true, instances: { instance_b1: true, instance_b2: true } }, ctxAt(20, 0)).state;
    assert.deepEqual([doneAt(s, 'instance_b1'), doneAt(s, 'instance_b2'), doneAt(s, 'read')], [iso(6, 0), iso(20, 0), iso(20, 0)], 'the second block completes it; the first block keeps 06:00');
    const timed = { instance_b1: doneAt(s, 'instance_b1'), instance_b2: doneAt(s, 'instance_b2') };
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: false, instances: { instance_b1: true, instance_b2: false } }, ctxAt(20, 5)).state;
    assert.deepEqual([doneAt(s, 'instance_b2'), doneAt(s, 'read')], [undefined, undefined], 'unticking a block unticks the habit');
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: true, instances: timed, at: iso(20, 0) }, ctxAt(20, 6)).state;
    assert.deepEqual([doneAt(s, 'instance_b1'), doneAt(s, 'instance_b2'), doneAt(s, 'read')], [iso(6, 0), iso(20, 0), iso(20, 0)], 'Undo with block times restores them all');
    assert.equal(r0(s).dailyLogs[D].instance_b2, true, 'a block given as a time is ticked');
    const pre = fresh();
    r0(pre).dailyLogs = { [D]: { instance_b1: true } };
    const later = run('toggle_habit_log', pre, { habitId: 'read', date: D, completed: false, instances: { instance_b1: true, instance_b2: true } }, ctxAt(21, 0)).state;
    assert.deepEqual([doneAt(later, 'instance_b1'), doneAt(later, 'instance_b2')], [undefined, iso(21, 0)], 'a block ticked before D150 gets no invented time');
}
ok('planned splits: each block stores its time; Undo with block times restores them');

// ---------- whatchadoin_ai Undo (stateUndo: diff and revert) ----------
{
    let s = fresh();
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: true }, ctxAt(6, 30)).state;
    const before = s;
    const after = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: false }, ctxAt(9, 0)).state;
    const back = revertChanges(after, diffState(before, after)).state as any;
    assert.equal(doneAt(back, 'read'), iso(6, 30), 'the AI Undo of an untick restores the time');
    const ticked = run('toggle_habit_log', before, { habitId: 'fajr', date: D, completed: true }, ctxAt(9, 1)).state;
    assert.equal(doneAt(revertChanges(ticked, diffState(before, ticked)).state, 'fajr'), undefined, 'the AI Undo of a tick removes it');
}
ok('whatchadoin_ai Undo restores doneAt with the tick (and removes it with an undone tick)');

// ---------- sync merge (granularUnionMerge) ----------
{
    const local = fresh(), remote = fresh();
    Object.assign(r0(local), { dailyLogs: { [D]: { fajr: true, read: false, box: true } }, doneAt: { [D]: { fajr: iso(5, 30), read: iso(6, 0), box: iso(18, 0) } } });
    Object.assign(r0(remote), { dailyLogs: { [D]: { fajr: true, walk: true }, '2026-12-23': { read: true } }, doneAt: { [D]: { fajr: iso(5, 10), walk: iso(17, 0) }, '2026-12-23': { read: iso(7, 0, 23) } } });
    const m = r0(granularUnionMerge(local, remote));
    assert.equal(m.doneAt[D].fajr, iso(5, 10), 'both ticked it: the earlier time');
    assert.deepEqual([m.doneAt[D].walk, m.doneAt[D].box, m.doneAt['2026-12-23'].read], [iso(17, 0), iso(18, 0), iso(7, 0, 23)], 'one side only: kept');
    assert.equal(m.doneAt[D].read, undefined, 'a time for a habit not done after the merge is dropped');
    const none = r0(granularUnionMerge(fresh(), fresh()));
    assert.equal('doneAt' in none, false, 'neither side has times: none added');
}
ok('sync merge: per day per habit, earlier time wins, only what is still ticked');

// ---------- loadState: old files, bad values, unknown keys ----------
{
    const old = loadState({ routines: [{ id: 'r', name: 'R', habits: [], dailyLogs: { [D]: { fajr: true } } }] });
    assert.equal('doneAt' in old.routines[0]!, false, 'a file from before D150 loads without doneAt');
    const raw = loadState({ routines: [{ id: 'r', name: 'R', habits: [], doneAt: {
        [D]: { fajr: iso(5, 0), gone: iso(6, 0), instance_b1: iso(7, 0), bad: 12, junk: 'soon', short: '12' },
        'not-a-date': { fajr: iso(5, 0) }, '2026-12-23': 'x', '2026-12-22': { bad: null }
    } }] });
    assert.deepEqual(raw.routines[0]!.doneAt, { [D]: { fajr: iso(5, 0), gone: iso(6, 0), instance_b1: iso(7, 0) } }, 'bad values and days dropped; unknown habit ids and block keys kept');
    assert.equal('doneAt' in loadState({ routines: [{ id: 'r', name: 'R', habits: [], doneAt: [1] }] }).routines[0]!, false, 'junk field dropped');
}
ok('loadState: old files load; bad values dropped; unknown keys kept');

// ---------- readers: read_state, get_daily_summary, read_daily_gist, whatchadoin_ai summary ----------
{
    let s = fresh();
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: true }, ctxAt(6, 5)).state;
    s = run('toggle_habit_log', s, { habitId: 'fajr', date: D, completed: true }, ctxAt(5, 15)).state;
    const st = run('read_state', s, {}, ctxAt(12, 0)).result;
    assert.deepEqual(st.habits.find((h: any) => h.id === 'read').doneAt, { time: '06:05', iso: iso(6, 5) }, 'read_state: 24 h local time plus ISO');
    assert.equal('doneAt' in st.habits.find((h: any) => h.id === 'box'), false, 'not done: no doneAt');
    assert.equal('doneAt' in st, false, 'read_state: no ever-growing history map (review 2); dailyLogs stays for existing callers');
    assert.equal(st.dailyLogs[D].fajr, true);
    const sum = run('get_daily_summary', s, {}, ctxAt(12, 0)).result;
    assert.deepEqual(sum.habits.doneOrder, [{ name: 'Fajr', time: '05:15', iso: iso(5, 15) }, { name: 'Read', time: '06:05', iso: iso(6, 5) }], 'the real order of the day');
    const store = { read: async () => ({ months: [], days: [] }), target: async () => 'J.md', append: async () => ({ note: 'J.md' }) };
    const gist = (await journalTools.read_daily_gist({ store, get: () => s } as any, {}, ctxAt(12, 0))).result as any;
    assert.deepEqual(gist.habits.find((h: any) => h.id === 'fajr').doneAt, { time: '05:15', iso: iso(5, 15) }, 'read_daily_gist');
    assert.equal('doneAt' in gist.habits.find((h: any) => h.id === 'box'), false);
    const brief = plannerSummary(s, D, false);
    assert.deepEqual(brief.habitsToday.filter(h => h.doneAt).map(h => [h.id, h.doneAt]), [['fajr', '05:15'], ['read', '06:05']], 'whatchadoin_ai summary: today\'s done times');
}
ok('readers: read_state, get_daily_summary (doneOrder), read_daily_gist and whatchadoin_ai\'s summary report the times');

// ---------- independent review (D151) ----------
{ // 1: Public Mode hides private habits' ticks and tick times (and private blocks' keys)
    let s = fresh();
    r0(s).habits.find((h: any) => h.id === 'fajr').isPublic = true;
    r0(s).templates = [{ id: 't1', name: 'Day', blocks: [{ id: 'pb', name: 'Fajr', habitId: 'fajr', startTime: 300, duration: 10, isPublic: true }, { id: 'xb', name: 'Read', habitId: 'read', startTime: 420, duration: 15 }] }];
    s = run('toggle_habit_log', s, { habitId: 'fajr', date: D, completed: true }, ctxAt(5, 0)).state;
    s = run('toggle_habit_log', s, { habitId: 'box', date: '2026-12-22', completed: true, late: true }, ctxAt(21, 0)).state;
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: false, instances: { instance_pb: true, instance_xb: true } }, ctxAt(6, 0)).state;
    const p = r0(publicState(s));
    assert.deepEqual([Object.keys(p.doneAt[D]).sort(), Object.keys(p.dailyLogs[D]).sort()], [['fajr', 'instance_pb'], ['fajr', 'instance_pb']], 'only the public habit and its public block');
    assert.deepEqual([p.doneAt['2026-12-22'], p.lateDone['2026-12-22'], p.dailyLogs['2026-12-22']], [undefined, undefined, undefined], 'a private late tick is gone, day and all');
    const st = run('read_state', publicState(s), {}, ctxAt(12, 0)).result;
    assert.equal(JSON.stringify(st).includes(iso(21, 0)), false, 'read_state in Public Mode carries no private tick time');
    assert.equal(r0(s).doneAt['2026-12-22'].box, iso(21, 0), 'the real state is untouched');
}
{ // re-review: a public habit planned inside a bundle keeps its sub-block key (`instance_<bundleBlock>-<sub>`), a private one loses it
    let s = fresh();
    r0(s).habits.find((h: any) => h.id === 'fajr').isPublic = true;
    r0(s).templates = [{ id: 't1', name: 'Day', blocks: [{ id: 'bb', name: 'Morning', isBundle: true, startTime: 300, duration: 30, subBlocks: [{ id: 's1', name: 'Fajr', habitId: 'fajr', duration: 10 }, { id: 's2', name: 'Read', habitId: 'read', duration: 15, startTimeOffset: 10 }] }] }];
    r0(s).dailyLogs = { [D]: { 'instance_bb-s1': true, 'instance_bb-s2': true } };
    const p = r0(publicState(s));
    assert.deepEqual(Object.keys(p.dailyLogs[D]), ['instance_bb-s1'], 'the public habit\'s bundle sub-block tick stays, the private one goes');
}
ok('review 1: Public Mode filters dailyLogs, lateDone and doneAt to public habits and their blocks (bundle sub-blocks too)');
{ // 3: a split habit ticked whole (no block keys), then one block unticked: the other blocks inherit the habit's time
    let s = fresh();
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: true }, ctxAt(6, 0)).state;
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: false, instances: { instance_b1: true, instance_b2: false } }, ctxAt(20, 0)).state;
    assert.deepEqual([doneAt(s, 'instance_b1'), doneAt(s, 'instance_b2'), doneAt(s, 'read')], [iso(6, 0), undefined, undefined], 'the kept block keeps 06:00, not now');
}
ok('review 3: blocks of a habit ticked whole inherit its time when one block is unticked');
{ // 4: Undo of an untick of a pre-D150 tick (no time) never invents one (plain, bundle, split)
    const old = fresh();
    r0(old).dailyLogs = { [D]: { read: true, fajr: true } };
    const back = retickInputs(r0(old), D, 'read');
    assert.deepEqual(back, { at: NO_TIME }, 'the Undo payload says: no time');
    let s = run('toggle_habit_log', old, { habitId: 'read', date: D, completed: false }, ctxAt(8, 0)).state;
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: true, ...back }, ctxAt(8, 1)).state;
    assert.deepEqual([r0(s).dailyLogs[D].read, doneAt(s, 'read')], [true, undefined], 'ticked back, still without a time');
    // bundle Undo (HabitsPane sends retickInputs per habit)
    const before = ['fajr', 'read'].map(id => ({ id, back: retickInputs(r0(old), D, id) }));
    s = run('toggle_habit_bundle', old, { bundleId: 'bun', date: D, completed: false }, ctxAt(8, 2)).state;
    for (const b of before) s = run('toggle_habit_log', s, { habitId: b.id, date: D, completed: true, ...b.back }, ctxAt(8, 3)).state;
    assert.equal(r0(s).doneAt?.[D], undefined, 'bundle Undo: no times invented');
    // split Undo (HabitList sends NO_TIME for blocks without a time)
    s = run('toggle_habit_log', old, { habitId: 'read', date: D, completed: false, instances: { instance_b1: false, instance_b2: false } }, ctxAt(8, 4)).state;
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: true, instances: { instance_b1: NO_TIME, instance_b2: NO_TIME }, ...back }, ctxAt(8, 5)).state;
    assert.deepEqual([r0(s).dailyLogs[D].instance_b1, doneAt(s, 'instance_b1'), doneAt(s, 'read')], [true, undefined, undefined], 'split Undo: blocks ticked, no times');
    // a block with no time of a habit that has one inherits the habit's time
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: false, instances: { instance_b1: false, instance_b2: false } }, ctxAt(9, 0)).state;
    s = run('toggle_habit_log', s, { habitId: 'read', date: D, completed: true, instances: { instance_b1: NO_TIME, instance_b2: iso(7, 0) }, at: iso(7, 0) }, ctxAt(9, 1)).state;
    assert.deepEqual([doneAt(s, 'instance_b1'), doneAt(s, 'instance_b2'), doneAt(s, 'read')], [iso(7, 0), iso(7, 0), iso(7, 0)]);
}
ok('review 4: Undo of a tick with no saved time keeps it timeless (plain, bundle, split)');
{ // 6: late Undo restores lateDone's time and doneAt's time separately
    let s = fresh();
    Object.assign(r0(s), { dailyLogs: { '2026-12-22': { box: true } }, lateDone: { '2026-12-22': { box: iso(21, 0) } }, doneAt: { '2026-12-22': { box: iso(21, 30) } } });
    const back = retickInputs(r0(s), '2026-12-22', 'box');
    assert.deepEqual(back, { at: iso(21, 30), late: true, lateAt: iso(21, 0) });
    s = run('toggle_habit_log', s, { habitId: 'box', date: '2026-12-22', completed: false, late: true }, ctxAt(9, 0)).state;
    s = run('toggle_habit_log', s, { habitId: 'box', date: '2026-12-22', completed: true, late: true, ...back }, ctxAt(9, 1)).state;
    assert.deepEqual([r0(s).lateDone['2026-12-22'].box, doneAt(s, 'box', '2026-12-22')], [iso(21, 0), iso(21, 30)], 'each its own time');
    // a pre-D150 late tick: lateDone back, doneAt still none
    const old = fresh();
    Object.assign(r0(old), { dailyLogs: { '2026-12-22': { box: true } }, lateDone: { '2026-12-22': { box: iso(21, 0) } } });
    const b2 = retickInputs(r0(old), '2026-12-22', 'box');
    let o = run('toggle_habit_log', old, { habitId: 'box', date: '2026-12-22', completed: false, late: true }, ctxAt(9, 0)).state;
    o = run('toggle_habit_log', o, { habitId: 'box', date: '2026-12-22', completed: true, ...b2 }, ctxAt(9, 1)).state;
    assert.deepEqual([r0(o).lateDone['2026-12-22'].box, doneAt(o, 'box', '2026-12-22')], [iso(21, 0), undefined]);
}
ok('review 6: late Undo restores lateDone and doneAt each with its own time');
{ // 7: a backfill or late tick says which day it was marked on
    let s = fresh();
    s = run('toggle_habit_log', s, { habitId: 'read', date: '2026-12-23', completed: true }, ctxAt(9, 0)).state;
    s = run('toggle_habit_log', s, { habitId: 'fajr', date: '2026-12-23', completed: true }, { today: D, now: at(5, 0, 23) }).state;
    const sum = run('get_daily_summary', s, { date: '2026-12-23' }, ctxAt(12, 0)).result;
    assert.deepEqual(sum.habits.doneOrder, [{ name: 'Fajr', time: '05:00', iso: iso(5, 0, 23) }, { name: 'Read', time: '09:00', iso: iso(9, 0), markedOn: D }], 'markedOn only when the tick was marked on another day');
    const store = { read: async () => ({ months: [], days: [] }), target: async () => 'J.md', append: async () => ({ note: 'J.md' }) };
    const gist = (await journalTools.read_daily_gist({ store, get: () => s } as any, { date: '2026-12-23' }, ctxAt(12, 0))).result as any;
    assert.deepEqual(gist.habits.find((h: any) => h.id === 'read').doneAt, { time: '09:00', iso: iso(9, 0), markedOn: D }, 'read_daily_gist too');
}
ok('review 7: readers add markedOn when a tick was marked on another day than the habit\'s');

console.log(`\nverify-tick-time: ${passedCount()} checks passed`);
process.exit(0);

// Shared helpers from the 2026-12-07 "one rule, one place" pass. Pure checks, no data file. Run: pnpm test:helpers
import assert from 'node:assert/strict';
import { ok, passedCount } from './_harness.ts';
import { addDays, datesBetween, formatDay, parseYmd, sundayOf, todayYmd, weekdayOf, ymdLocal } from '../src/utils/localDate.ts';
import { countdown, pickIslandItem } from '../src/utils/nowIsland.ts';
import { resolvePaneWidth } from '../src/components/PaneResizer.tsx';
import { formatMinutesToTime, normalizeDayMapping, normalizeDayName, parseTimeStringToMinutes } from '../src/utils/time.ts';

// ---------- dates ----------
assert.equal(ymdLocal(new Date(2026, 0, 5, 23, 59)), '2026-01-05', 'local date, not UTC');
assert.equal(todayYmd(), ymdLocal(new Date()));
assert.equal(parseYmd('2026-12-07').getHours(), 0, 'local midnight (new Date("YYYY-MM-DD") is UTC midnight)');
assert.equal(addDays('2026-12-31', 1), '2027-01-01');
assert.equal(addDays('2026-03-01', -1), '2026-02-28');
assert.equal(weekdayOf('2026-12-06'), 0, '6 Dec 2026 is a Sunday');
assert.equal(sundayOf('2026-12-12'), '2026-12-06');
assert.equal(sundayOf('2026-12-06'), '2026-12-06');
ok('ymdLocal / parseYmd / addDays / sundayOf are local and roll months and years');

assert.deepEqual(datesBetween('2026-12-30', '2027-01-02'), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
assert.deepEqual(datesBetween('2026-12-08', '2026-12-07'), [], 'start after end: none');
assert.equal(datesBetween('2025-01-01', '2026-12-31').length, 365, 'capped');
ok('datesBetween: inclusive, empty when reversed, capped at 365 (was a UTC-parsed loop, 4 copies)');

assert.equal(formatDay('2026-12-07', '2026-12-07'), 'Today');
assert.equal(formatDay('2026-12-06', '2026-12-07'), 'Yesterday', 'compared as dates: late at night it used to say "Sun, Dec 6"');
assert.equal(formatDay('2026-12-08', '2026-12-07'), 'Tomorrow');
assert.match(formatDay('2026-12-01', '2026-12-07'), /1/);
ok('formatDay names today / yesterday / tomorrow by date, not by hours elapsed');

// ---------- times and weekdays ----------
assert.equal(parseTimeStringToMinutes('2:30 PM'), 870);
assert.equal(parseTimeStringToMinutes('14:30'), 870);
assert.equal(parseTimeStringToMinutes('12am'), 0);
assert.equal(parseTimeStringToMinutes('12:15 pm'), 735);
assert.equal(parseTimeStringToMinutes('840'), 840);
assert.equal(parseTimeStringToMinutes(5000), 1439, 'clamped');
assert.equal(formatMinutesToTime(870), '2:30 PM');
assert.equal(formatMinutesToTime(0), '12:00 AM');
ok('time parse/format: 12h, 24h, bare minutes, clamped');

assert.equal(normalizeDayName('mon'), 'Monday');
assert.equal(normalizeDayName('THURSDAY'), 'Thursday');
assert.equal(normalizeDayName(0), 'Sunday');
assert.equal(normalizeDayName('6'), 'Saturday');
assert.equal(normalizeDayName('t'), null, 'ambiguous; the app copy used to read it as Tuesday');
assert.deepEqual(normalizeDayMapping({ 1: 'a', Monday: 'b', tue: 'c' }), { Monday: 'b', Tuesday: 'c' }, 'a name key wins over a numeric one');
ok('one weekday parser for app and MCP');

// ---------- habits ----------
{
    const { habitsOf } = await import('../src/utils/dailyGist.ts');
    const a = { id: 'a', name: 'A' }, b = { id: 'b', name: 'B', type: 'weekly' };
    assert.deepEqual(habitsOf({ habits: [a, b] } as any), [a, b], 'flat list as is');
    assert.deepEqual(habitsOf({ habits: { daily: [a], weekly: [b] } } as any), [a, b], 'old daily/weekly split flattened');
    assert.deepEqual(habitsOf(null), []);
    assert.deepEqual(habitsOf({} as any), []);
    ok('habitsOf: one reader for both habit shapes (app hook had 9 inline copies, MCP 1)');
}

// ---------- whatchadoin's folders (D146) + the old month note path ----------
{
    const { cleanVaultFolder, legacyFolderPins, resolveVaultFolder, VAULT_FOLDERS } = await import('../src/utils/vaultFolders.ts');
    const { legacyMonthPath } = await import('../src/utils/journalNotes.ts');
    assert.equal(cleanVaultFolder(' /Notes//Journal/ ', 'd'), 'Notes/Journal');
    assert.equal(cleanVaultFolder('a\\b', 'd'), 'a/b');
    for (const bad of ['', '/', '../x', 'a/./b', 5, null]) assert.equal(cleanVaultFolder(bad, 'd'), 'd', `refused: ${String(bad)}`);
    assert.deepEqual(VAULT_FOLDERS, { ai: 'whatchadoin/ai', memo: 'whatchadoin/memo', journal: 'whatchadoin/journal' });
    const none = () => false, old = (f: string) => f === 'whatchadoin_memo';
    assert.equal(resolveVaultFolder({}, 'memo', none), 'whatchadoin/memo', 'new install: the new default');
    assert.equal(resolveVaultFolder({}, 'memo', old), 'whatchadoin_memo', 'setting absent + old folder exists: kept');
    assert.equal(resolveVaultFolder({ memoFolder: 'Notes/Memos' }, 'memo', old), 'Notes/Memos', 'a set folder always wins');
    assert.equal(resolveVaultFolder({ memoFolder: '../out' }, 'memo', old), 'whatchadoin/memo', 'an unsafe setting gives the default, never leaves the vault');
    assert.deepEqual(legacyFolderPins({ aiFolder: 'X' }, (f) => f.startsWith('whatchadoin_')), { memoFolder: 'whatchadoin_memo', journalFolder: 'whatchadoin_journal' }, 'pins only absent settings whose old folder exists');
    assert.deepEqual(legacyFolderPins(null, none), {});
    assert.equal(legacyMonthPath('whatchadoin_journal', '2026-12-07'), 'whatchadoin_journal/Journal — December 2026.md');
    assert.equal(legacyMonthPath('../evil', '2026-12-07'), 'whatchadoin/journal/Journal — December 2026.md', 'unsafe folder cleaned');
    const { resolveStatePath: rs } = await import('../src/utils/vaultFolders.ts');
    assert.equal(rs(null, () => false), 'whatchadoin/data/routine.json');
    assert.equal(rs({}, (f) => f === 'data/whatchadoin/routine.json'), 'data/whatchadoin/routine.json');
    assert.equal(rs({ statePath: ' x/y.json ' }, () => true), 'x/y.json');
    assert.equal(rs({ statePath: '../x.json' }, (f) => f === 'data/whatchadoin/routine.json'), 'data/whatchadoin/routine.json', 'unusable value falls back like the MCP');
    assert.equal(rs({ statePath: 'wiki\\Planner.JSON' }, () => false), 'wiki/Planner.JSON', 'backslashes and any-case .json, same as the plugin');
    ok('folders: whatchadoin/ai|memo|journal defaults, old folders kept for existing installs, paths stay in the vault');
}

// ---------- Public Mode: one boolean, no "[public]" text search (his decision 2026-12-07) ----------
{
    const { isPublicItem, visibleIn, milestoneIdentity, isMilestonePublic, setMilestonePublic } = await import('../src/utils/publicItems.ts');
    assert.equal(isPublicItem({ isPublic: true, name: 'x' }), true);
    assert.equal(isPublicItem({ name: 'Run [public]' }), false, 'text in a name never makes an item public');
    assert.equal(isPublicItem({ isPublic: false }), false);
    assert.equal(isPublicItem(undefined), false);
    const items = [{ name: 'a' }, { name: 'b', isPublic: true }];
    assert.deepEqual(items.filter(visibleIn(false)), items, 'Public Mode off: everything');
    assert.deepEqual(items.filter(visibleIn(true)), [items[1]], 'Public Mode on: public only');
    ok('items: public only by their isPublic switch');

    // A milestone's flag survives the done mark, a new note and a move; it is keyed by tag + name, not by text.
    const block = '**@Read-Quran** - **Khatm**';
    assert.equal(milestoneIdentity(block), milestoneIdentity('**@read-quran** - **[x] Khatm**  \nwith a note'));
    assert.notEqual(milestoneIdentity(block), milestoneIdentity('**Khatm**'), 'tag is part of it');
    let map = setMilestonePublic({}, [], { dates: ['2026-12-20', '2026-12-27'], block }, true);
    assert.equal(isMilestonePublic(map, '2026-12-20', '**@Read-Quran** - **[x] Khatm**'), true, 'done mark keeps it');
    assert.equal(isMilestonePublic(map, '2026-12-21', block), false, 'per date');
    assert.equal(isMilestonePublic(undefined, '2026-12-20', block), false, 'new milestones are private');
    // edit: renamed and moved, still public
    map = setMilestonePublic(map, [['2026-12-20', block]], { dates: ['2026-12-22'], block: '**@Read-Quran** - **Khatm 2**' }, true);
    assert.equal(isMilestonePublic(map, '2026-12-20', block), false);
    assert.equal(isMilestonePublic(map, '2026-12-22', '**@Read-Quran** - **Khatm 2**'), true);
    // switched off, then deleted: no empty dates left behind
    map = setMilestonePublic(map, [['2026-12-22', '**@Read-Quran** - **Khatm 2**']], { dates: ['2026-12-22'], block: '**@Read-Quran** - **Khatm 2**' }, false);
    map = setMilestonePublic(map, [['2026-12-27', block]], null, false);
    assert.deepEqual(map, {});
    ok('milestones: own Public flag per date, keyed by tag + name, survives done/note/rename/move, cleans up');
}

// ---------- Clear completed + Undo while the list changes (review follow-up 3) ----------
{
    const { clearDone, restoreRemoved } = await import('../src/utils/clearDone.ts');
    const before = [{ id: 'a', completed: true }, { id: 'b' }, { id: 'c', completed: true }];
    const live = [...before, { id: 'new' }]; // added while the dialog was open
    const { next, removed } = clearDone(live);
    assert.deepEqual(next.map(x => x.id), ['b', 'new'], 'an item added meanwhile is kept');
    const later = [...next, { id: 'later' }];
    assert.deepEqual(restoreRemoved(later, removed, live).map(x => x.id), ['a', 'b', 'c', 'new', 'later'], 'undo restores places and keeps newer items');
    ok('clear completed: works on the live list; undo puts items back without dropping new ones');
}

// ---------- pane resize ----------
assert.equal(resolvePaneWidth(100, 1600, 340), null, 'a drag past the snap point hides the pane');
assert.equal(resolvePaneWidth(180, 1600, 340), 240, 'a small open pane keeps a readable minimum');
assert.equal(resolvePaneWidth(1200, 1600, 340), 1600 - 340 - 360 - 32, 'the middle pane keeps 360px');
assert.equal(resolvePaneWidth(420.4, 1600, 340), 420);
ok('pane resize: snap to rail, minimum width, middle pane keeps room');

// ---------- now island ----------
{
    const h = (id: string, startTime: number | null, endTime: number | null, done = false) => ({ id, name: id, startTime, endTime, done });
    const day = [h('fajr', 300, 330), h('adhkar', 330, 345, true), h('hifz', 360, 405), h('anytime', null, null), h('zuhr', 750, 760)];
    assert.deepEqual(pickIslandItem(day, 305), { kind: 'now', habit: day[0], late: false }, 'current unticked habit');
    assert.equal((pickIslandItem(day, 320) as { late: boolean }).late, true, 'due 10+ min and not started: soft nudge');
    assert.deepEqual(pickIslandItem(day, 340), { kind: 'missed', habit: day[0] }, 'current slot done: the habit skipped most recently');
    assert.deepEqual(pickIslandItem(day, 420), { kind: 'missed', habit: day[2] }, 'most recent miss wins');
    assert.deepEqual(pickIslandItem(day, 500), { kind: 'next', habit: day[4], inMinutes: 250 }, 'misses older than an hour are left to the Gist');
    assert.equal(pickIslandItem(day, 900), null, 'day finished');
    assert.equal(pickIslandItem([h('x', 300, 300)], 300), null, 'zero-length blocks never show');
    assert.equal(countdown(25), '25m');
    assert.equal(countdown(65), '1h 05m');
    ok('now island: now, else missed within the hour, else next; never anytime habits');
}

{
    // His ask 2026-12-10: a short item owes its own shortfall next day; the umbrella's backlog is their sum.
    const { rolloverCounterIfNeeded } = await import('../src/utils/counterModel.ts');
    const { counterStepProgress, stepCarried, payStepsOwed } = await import('../src/utils/counterSteps.ts');
    const fz = { id: 'fz', name: 'Face Zikr', cadence: 'daily' as const, targetCount: 200, stepOrder: 'any' as const, createdAt: 0,
        steps: [{ name: 'SubhanAllah', target: 100, done: 99 }, { name: 'Alhamdulillah', target: 100, done: 100 }],
        backlog: 0, todayCount: 199, lastActiveDate: '2026-12-10', pastDaysCount: 0, pastTotalDid: 0 };
    const d1 = rolloverCounterIfNeeded(fz, '2026-12-11');
    assert.deepEqual(d1.steps!.map((x) => stepCarried(x, 0)), [1, 0]); // target stays 100; 1 carried over apart
    assert.equal(stepCarried(d1.steps![0]!, 101), 0); // one extra today pays it off live
    assert.equal(d1.backlog, 1);
    assert.ok(d1.steps!.every((x) => !x.done));
    const d3 = rolloverCounterIfNeeded(d1, '2026-12-13'); // two whole days missed
    assert.deepEqual(d3.steps!.map((x) => x.owed), [201, 200]);
    assert.equal(d3.backlog, 401);
    assert.equal(counterStepProgress(d3, 0)!.target, 100); // today's target never includes what is carried
    const paid = payStepsOwed(d3.steps, 250)!; // a past-day count pays items in order
    assert.deepEqual(payStepsOwed(d3.steps, 34, 1)!.map((x) => x.owed || 0), [201, 166]); // a linked item pays its own
    assert.deepEqual(paid.map((x) => x.owed || 0), [0, 151]);
    const { carriedOverLive } = await import('../src/utils/counterStore.ts');
    assert.equal(carriedOverLive(40000, 8000, 0), 40000); // Walk: today's 8000 is not carried over
    assert.equal(carriedOverLive(40000, 8000, 9000), 39000);
    const { rebaseSteps } = await import('../src/utils/counterSteps.ts');
    const renamed = rebaseSteps(d3, ['SubhanAllah x100', 'Alhamdulillahi Rabbil-alamin x100'], 'any').steps;
    assert.deepEqual(renamed.map((x) => x.owed), [201, 200]); // an item renamed in place keeps what it owes
    const grown = rebaseSteps(d3, ['SubhanAllah x100', 'New x100', 'Other x100'], 'any').steps;
    assert.deepEqual(grown.map((x) => x.owed), [201, undefined, undefined]); // a changed list length: names only
    ok('carried over is past days only, per item and per counter; today\'s target stays apart');
}

{
    const { withoutHabit } = await import('../src/utils/templateBlocks.ts');
    const r: any = { templates: [{ id: 't', blocks: [{ id: 'a', habitId: 'x', startTime: 0, duration: 10 }, { id: 'b', habitId: 'y', startTime: 10, duration: 10 },
        { id: 'c', isBundle: true, startTime: 20, duration: 30, subBlocks: [{ habitId: 'x', duration: 10, startTimeOffset: 0 }, { habitId: 'y', duration: 20, startTimeOffset: 10 }] }] }],
        habitBundles: [{ id: 'B', items: [{ habitId: 'x' }] }, { id: 'C', items: [{ habitId: 'x' }, { habitId: 'y' }] }] };
    const out = withoutHabit(r, 'x');
    const blocks: any[] = out.templates![0]!.blocks;
    assert.deepEqual(blocks.map((b) => b.id), ['b', 'c']);
    assert.deepEqual([blocks[1].duration, blocks[1].subBlocks[0].startTimeOffset], [20, 0]);
    assert.deepEqual(out.habitBundles!.map((b: any) => b.id), ['C']);
    ok('deleting a habit removes its blocks and bundle items (app and MCP share one rule)');
}

console.log(`\nverify-helpers: ${passedCount()} checks passed`);

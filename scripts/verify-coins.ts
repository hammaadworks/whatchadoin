// Coins model checks (D76, D77): statuses, analysis numbers, signals and the lossless ₹0 tidy.
import assert from 'node:assert/strict';
import {analyseCoins, buildMonths, coinsSignals, isNoEarningsSource, NO_EARNINGS, tidyCoinsEntries} from '../src/utils/coinsModel.ts';
import {applyMonthDraft, zeroRowsFor} from '../src/components/coins/CoinsMonths.tsx';

const now = {year: 2026, month: 12, day: 7, daysInMonth: 31};
const e = (id: string, year: number, month: number, amount: number, source: string, notes = '') => ({id, year, month, amount, source, notes});

const entries = [
    e('a', 2026, 7, 0, 'Broke'),
    e('b', 2026, 7, 0, 'Job'),
    e('c', 2026, 8, 25000, 'xmfclub'),
    e('d', 2026, 9, 0, 'Broke / Nil', 'building'),
    // Oct + Nov 2026 missing, Dec = this month (open)
    {id: 'bad'} as any, // malformed rows are ignored, never counted
];

// statuses
const cells = buildMonths(entries as any, now);
const st = Object.fromEntries(cells.map(c => [c.key, c.status]));
assert.equal(st['2026-07'], 'zero');
assert.equal(st['2026-08'], 'paid');
assert.equal(st['2026-09'], 'zero');
assert.equal(st['2026-10'], 'missing');
assert.equal(st['2026-11'], 'missing');
assert.equal(st['2026-12'], 'open');

// analysis
const a = analyseCoins(entries as any, {'2026': 120000}, now);
assert.equal(a.totals.lifetime, 25000);
assert.equal(a.totals.paidMonths, 1);
assert.equal(a.totals.zeroMonths, 2);
assert.equal(a.totals.missingMonths, 2);
assert.deepEqual(a.missing, [{from: '2026-10', to: '2026-11', count: 2}]);
assert.equal(a.last3.total, 0, 'last 3 complete months are Sep, Oct, Nov = 0 (no "paid months only" shortcut)');
assert.equal(a.thisYear.monthsLeft, 1, 'December counts as a month left');
assert.equal(a.thisYear.neededPerMonth, 1440000 - 25000);
assert.equal(a.bySource.length, 1, 'zero rows are not an income source');
assert.equal(a.bySource[0]!.source, 'xmfclub');
assert.equal(a.streaks.currentPaid, 0);
assert.equal(a.streaks.longestPaid, 1);
const sig = coinsSignals(a, n => `₹${n}`);
assert.equal(sig[0]!.id, 'missing', 'missing months come first');
assert.ok(sig.length <= 4);

// tidy: duplicate ₹0 rows merge, names unify, real notes are kept
assert.ok(isNoEarningsSource('Broke') && isNoEarningsSource('broke / nil') && !isNoEarningsSource('Job'));
const t = tidyCoinsEntries(entries as any);
const jul = t.entries.filter((x: any) => x.year === 2026 && x.month === 7);
assert.equal(jul.length, 1);
assert.equal(jul[0]!.source, NO_EARNINGS);
assert.equal(jul[0]!.id, 'a', 'keeps the first id');
assert.equal(jul[0]!.notes, '', 'no source names stuffed into notes');
const sep = t.entries.find((x: any) => x.year === 2026 && x.month === 9)!;
assert.equal(sep.notes, 'building');
assert.equal(t.removed.length, 1);
assert.ok(t.entries.some((x: any) => x.id === 'bad'), 'unknown rows are never dropped');
assert.deepEqual(t.entries.find((x: any) => x.id === 'c'), entries[2], 'paid rows untouched');
// idempotent
assert.equal(tidyCoinsEntries(t.entries).removed.length, 0);

// month draft: keeps ids and extra fields, fills only empty months, never overwrites
const withExtra = [...entries.slice(0, 4), {...e('x', 2026, 8, 5000, 'Stocks'), tag: 'keep-me'}] as any[];
const next = applyMonthDraft(withExtra, 2026, 8, [
    {id: 'c', source: 'xmfclub', amount: '26000', notes: 'fees'},
    {id: 'x', source: 'Stocks', amount: '5000', notes: ''},
], ['2026-09', '2026-10']);
assert.equal(next.find((r: any) => r.id === 'c')!.amount, 26000);
assert.equal(next.find((r: any) => r.id === 'x')!.tag, 'keep-me');
assert.equal(next.filter((r: any) => r.year === 2026 && r.month === 9).length, 1, 'Sep was logged: not overwritten');
assert.equal(next.filter((r: any) => r.year === 2026 && r.month === 10).length, 2, 'Oct was empty: filled');
assert.equal(zeroRowsFor(['2026-10'])[0]!.source, NO_EARNINGS);
assert.equal(next.find((r: any) => r.id === 'c')!.isPublic, undefined, 'entries are private by default');
// Public switch per entry: on is saved as a flag, off removes it (never text in the source or note)
const pub = applyMonthDraft(withExtra, 2026, 8, [{id: 'c', source: 'xmfclub', amount: '26000', notes: '', isPublic: true}], ['2026-10']);
assert.equal(pub.find((r: any) => r.id === 'c')!.isPublic, true);
assert.equal(pub.find((r: any) => r.year === 2026 && r.month === 10)!.isPublic, true, 'a filled month copies the switch');
const off = applyMonthDraft(pub, 2026, 8, [{id: 'c', source: 'xmfclub', amount: '26000', notes: '', isPublic: false}], []);
assert.ok(!('isPublic' in off.find((r: any) => r.id === 'c')!), 'switched off: flag removed');

console.log('coins: all checks passed');

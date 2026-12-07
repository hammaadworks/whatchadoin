// Schema checks: the three loaders (app storage, Gist sync, MCP) turn old and current files into a whole state, and
// a current file loses nothing. Fixtures only: the real planner file is never read. Run: pnpm test:sync
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeBrowser, ok, passedCount } from './_harness.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
assert.ok(!fs.existsSync(path.join(root, 'routine.json')), 'stale root routine.json must not exist (data/routine.json is the one file)');
assert.ok(!fs.existsSync(path.join(root, 'vite.config.js')) && fs.existsSync(path.join(root, 'vite.config.ts')), 'one vite config (.ts)');
ok('repo hygiene: one data file location, one vite config');

fakeBrowser({ host: { read: async () => null, write: async () => {} } });
process.env.WHATCHADOIN_STATE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wcd-schema-')), 'routine.json');
process.env.WHATCHADOIN_SYNC = 'off';
const { stateProblem } = await import('../src/utils/stateShape.ts');
const { createDefaultState } = await import('../src/types/schema.ts');
const { storageManager } = await import('../src/services/storageManager.ts');
const { normalizeRemotePayload } = await import('../src/sync.ts');
const { normalizeLoadedState } = await import('../mcp-server/store.ts');

const loaders: Record<string, (s: any) => any> = {
    app: (s) => { storageManager.setState(structuredClone(s), false); return storageManager.getState(); },
    gist: (s) => normalizeRemotePayload(JSON.stringify(s)),
    mcp: (s) => normalizeLoadedState(structuredClone(s)),
};

// A current file with something in every section.
const full: any = createDefaultState();
full.lineage = 'L1';
full.routines[0].habits = [{ id: 'h1', name: 'Read', duration: 20, time: '20m', type: 'daily', routineGoalId: null }];
full.plans.lifePlans = [{ id: 'm1', name: 'Plan', content: 'x', folderId: null, createdAt: '2026-12-01T00:00:00.000Z' }];
full.goals.life = [{ id: 'g1', name: 'Hajj', type: 'life' }];
full.goals.money = [{ id: 'g2', name: 'Car', type: 'money', cost: 5 }];
full.tasks.quick = [{ id: 't1', name: 'Call', completed: false, createdAt: '2026-12-01T00:00:00.000Z' }];
full.counters = [{ id: 'c1', name: 'Zikr', cadence: 'daily', targetCount: 33, todayCount: 3, backlog: 0, lastActiveDate: '2026-12-07', createdAt: 1 }];
full.milestones = { '2026-12-20': '**Launch**' };
full.coins = { entries: [{ id: 'e1', year: 2026, month: 11, amount: 100, source: 'Job' }], targets: { 2026: 1000 } };
full.quotes = [{ id: 'q1', text: 'Bismillah' }];
full.settings.currency = 'INR';
assert.equal(stateProblem(full), null);

/** Every value in `expected` is still in `actual` (a loader may add defaults, never drop or change data). */
function assertKeeps(actual: any, expected: any, at: string): void {
    if (expected === null || typeof expected !== 'object') return assert.deepEqual(actual, expected, at);
    assert.ok(actual && typeof actual === 'object', `${at} missing`);
    for (const k of Object.keys(expected)) assertKeeps(actual[k], expected[k], `${at}.${k}`);
}

for (const [name, load] of Object.entries(loaders)) {
    const out = load(full);
    assert.equal(stateProblem(out), null, `${name}: whole state`);
    // updatedAt: the app stamps its own save time. lineage: a Gist pull drops it on purpose, so the next write takes the
    // local file's lineage (storageManager.queueLocalApiWrite) instead of marking the file as another history.
    const { updatedAt: _u, lineage, ...data } = full;
    assertKeeps(out, data, name);
    if (name !== 'gist') assert.equal(out.lineage, lineage, `${name}: lineage kept`);
}
ok('app, Gist and MCP loaders keep every section of a current file and return a whole state');

// An empty or very old file still loads into something every writer accepts.
for (const [name, load] of Object.entries(loaders)) {
    const out = load({ routines: [{ id: 'r', name: 'Old', habits: { daily: [{ id: 'h', name: 'x' }], weekly: [] } }], lifeGoals: [{ id: 'g', name: 'G' }], quickTasks: [] });
    assert.ok(Array.isArray(out.routines) && out.routines.length > 0, `${name}: routines kept`);
    assert.equal(typeof out.activeRoutineId, 'string', `${name}: activeRoutineId`);
    assert.ok(Array.isArray(out.goals.life) && Array.isArray(out.tasks.quick) && Array.isArray(out.counters), `${name}: sections are lists`);
}
ok('old flat files load into the canonical sections');

console.log(`\nverify-sync-and-schema: ${passedCount()} checks passed`);
process.exit(0);

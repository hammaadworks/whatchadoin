// Data-safety tests (audit F1-F4). Run: pnpm test:safety
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fakeBrowser, ok, passedCount } from './_harness.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wcd-safety-'));
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// ---------- browser-side globals: in-memory file host + localStorage ----------
let diskText: string | null = null;
let refuseWrites = 0; // > 0: the host refuses every write (counts attempts), like the plugin's state gate
const mem = fakeBrowser({ host: { read: async () => diskText, write: async (j: string) => {
    if (refuseWrites) { refuseWrites++; throw new Error('Refusing to write: payload is not a whatchadoin state (test).'); }
    diskText = j;
} } });
const events: any[] = [];
(globalThis as any).window.dispatchEvent = (e: any) => { events.push(e); return true; };

const { storageManager } = await import('../src/services/storageManager.ts');
const { createDefaultState } = await import('../src/types/schema.ts');

const disk = () => JSON.parse(diskText as string);
const task = (id: string) => ({ id, title: id, text: id, name: id, done: false, createdAt: new Date().toISOString() }) as any;
const settle = () => sleep(500); // > LOCAL_API_DEBOUNCE_MS
const mcpEdit = (title: string) => { // what the MCP Store.save() does: revision + 1 on the file
    const d = disk();
    d.tasks.quick.push(task(title));
    d.revision += 1;
    d.updatedAt = new Date().toISOString();
    diskText = JSON.stringify(d, null, 2);
};
const backupHas = (id: string) => {
    const b = mem.get('whatchadoin_conflict_backup');
    return !!b && JSON.stringify(JSON.parse(b).state.tasks.quick).includes(id);
};
const seedFile = (rev: number, lineage?: string) => {
    const s: any = createDefaultState();
    s.revision = rev;
    if (lineage) s.lineage = lineage;
    diskText = JSON.stringify(s, null, 2);
    storageManager.setState(JSON.parse(diskText), false);
    (storageManager as any).setBase(rev);
    mem.delete('whatchadoin_conflict_backup');
};

console.log('Test 1: F1 UI edit vs MCP edit, one and two UI edits (cases A and B)');
for (const uiEdits of [1, 2]) {
    seedFile(101, 'L1');
    mcpEdit('mcp-task');                                  // file -> 102 before the UI wrote
    for (let i = 0; i < uiEdits; i++) storageManager.updateQuickTasks(p => [...p, task(`ui-${i}`)]);
    await settle();
    const f = disk();
    assert(JSON.stringify(f.tasks.quick).includes('mcp-task'), `MCP edit lost (ui edits=${uiEdits})`);
    assert(backupHas('ui-0'), `UI edit not preserved in backup (ui edits=${uiEdits})`);
    assert(JSON.stringify(storageManager.getState().tasks.quick).includes('mcp-task'), 'app did not adopt the file');
    ok(`ui edits=${uiEdits}: file kept MCP edit, UI edit saved in backup`);
}

console.log('Test 1b: normal edit with no conflict still writes');
seedFile(101, 'L1');
storageManager.updateQuickTasks(p => [...p, task('plain')]);
await settle();
assert(JSON.stringify(disk().tasks.quick).includes('plain'), 'plain edit not written');
assert(disk().revision === 102 && disk().lineage === 'L1', 'revision/lineage not kept');
ok('plain edit written, revision 102, lineage kept');
// second write after our own write must not be seen as a conflict
storageManager.updateQuickTasks(p => [...p, task('plain2')]);
await settle();
assert(JSON.stringify(disk().tasks.quick).includes('plain2'), 'second edit not written');
ok('consecutive edits both written');

console.log('Test 1c: no-op edit does not bump revision');
const before = disk().revision;
storageManager.updateQuickTasks(p => p);
await settle();
assert(disk().revision === before, 'no-op bumped revision');
ok('no-op keeps revision');
{
    // The plugin refuses any write that fails the shared state gate, so what the app writes must always pass it.
    const { stateJsonProblem } = await import('../src/utils/stateShape.ts');
    assert.strictEqual(stateJsonProblem(diskText), null, 'the app\'s own save fails the plugin gate');
}
ok('the app\'s own saves pass the shared state gate');

console.log('Test 2: F2 stale local copy with a higher revision must not overwrite the file');
seedFile(101, 'NEW');                                   // file re-seeded
const stale: any = createDefaultState();
stale.revision = 140; stale.lineage = 'OLD'; stale.tasks.quick = [task('stale-only')];
storageManager.setState(stale, false);                  // browser holds the old copy
(storageManager as any).baseRevision = 140;
const fileBefore = diskText;
await storageManager.syncFromLocalDiskIfNewer();
await settle();
assert.strictEqual(diskText, fileBefore, 'stale local copy overwrote the file');
assert(!JSON.stringify(storageManager.getState().tasks.quick).includes('stale-only'), 'app kept stale state');
assert(storageManager.getState().lineage === 'NEW', 'did not adopt file lineage');
assert(backupHas('stale-only'), 'stale copy was not backed up');
ok('file untouched, app adopted file, stale copy backed up');

console.log('Test 2b: same revision, different save (two writers both reached rev N) -> the file is adopted, not overwritten');
seedFile(200, 'NEW');
await storageManager.syncFromLocalDiskIfNewer(); await settle();          // app in step with rev 200
const other = disk(); other.tasks.quick = [task('from-other-writer')]; other.updatedAt = new Date(Date.now() + 5000).toISOString();
diskText = JSON.stringify(other);                                         // another writer saved its own rev 200
const before2b = diskText;
await storageManager.syncFromLocalDiskIfNewer(); await settle();
assert.strictEqual(diskText, before2b, 'same-revision file was overwritten');
assert(JSON.stringify(storageManager.getState().tasks.quick).includes('from-other-writer'), 'app missed a same-revision change');
ok('same revision with a different updatedAt is adopted');

console.log('Test 2c: same revision AND same time, but an older reader dropped a field it did not know -> the file is adopted');
{
    const d = disk(); d.revision = 300; d.settings.lifeAreas = [{ id: 'a1', name: 'Fajr', color: '#00BFFF' }]; d.updatedAt = new Date().toISOString();
    diskText = JSON.stringify(d);
    await storageManager.syncFromLocalDiskIfNewer(); await settle();      // in step with the file (rev 300, has areas)
    const lossy: any = JSON.parse(JSON.stringify(storageManager.getState())); delete lossy.settings.lifeAreas;
    (storageManager as any).state = lossy;                                 // what an older build saved locally at the same revision
    const fileBefore2c = diskText;
    await storageManager.syncFromLocalDiskIfNewer(); await settle();
    assert.strictEqual(diskText, fileBefore2c, 'the file was overwritten by the lossy copy');
    assert.equal(storageManager.getState().settings.lifeAreas?.length, 1, 'the app kept a copy that lost a field the file has');
}
ok('same revision, different content: the file wins (an older reader cannot hide newer fields)');

console.log('Test 2b: old file without lineage loads and gets one on first write; unsynced offline edits push when file unchanged');
seedFile(50);
assert(!disk().lineage);
storageManager.updateQuickTasks(p => [...p, task('offline')]);
await settle();
assert(typeof disk().lineage === 'string' && disk().revision === 51, 'lineage not added on first write');
ok('lineage assigned on first write, old file still loads');

// ---------- F3: MCP store never overwrites a corrupt file ----------
console.log('Test 3: F3 corrupt file is never overwritten by the MCP store');
const statePath = path.join(tmp, 'routine.json');
process.env.WHATCHADOIN_STATE_PATH = statePath;
const good: any = createDefaultState(); good.revision = 7; good.lineage = 'LG';
fs.writeFileSync(statePath, JSON.stringify(good));
const { store } = await import('../mcp-server/store.ts');
assert.strictEqual(store.getState().revision, 7);
// corrupt it (mtime must move)
await sleep(20);
const garbage = '<<<<<<< HEAD\n{"revision": 9';
fs.writeFileSync(statePath, garbage);
const st = store.getState();                            // keeps last good state
assert.strictEqual(st.revision, 7, 'did not keep last good state');
assert.throws(() => store.save(), /unreadable/, 'save over corrupt file did not throw');
assert.strictEqual(fs.readFileSync(statePath, 'utf-8'), garbage, 'corrupt file was modified');
const copies = fs.readdirSync(tmp).filter(f => f.startsWith('routine.json.corrupt-'));
assert.strictEqual(copies.length, 1, 'expected exactly one corrupt copy, got ' + copies.length);
store.getState(); store.getState();
assert.strictEqual(fs.readdirSync(tmp).filter(f => f.startsWith('routine.json.corrupt-')).length, 1, 'copied more than once');
ok('kept last good state, save refused, file intact, copied once');
// recovery
await sleep(20);
fs.writeFileSync(statePath, JSON.stringify(good));
store.getState(); store.save();
assert.strictEqual(JSON.parse(fs.readFileSync(statePath, 'utf-8')).revision, 8);
ok('works again once the file is valid (revision 7 -> 8, lineage kept)');
assert.strictEqual(JSON.parse(fs.readFileSync(statePath, 'utf-8')).lineage, 'LG');

// no good state yet + corrupt file: tools error, nothing written (fresh process)
const { spawnSync } = await import('node:child_process');
const p2 = path.join(tmp, 'sub'); fs.mkdirSync(p2);
const corruptOnly = path.join(p2, 'routine.json');
fs.writeFileSync(corruptOnly, 'not json');
const r = spawnSync(process.execPath, ['--import', 'tsx', '-e',
    `const {store}=await import(${JSON.stringify(path.resolve('mcp-server/store.ts'))});let e='';try{store.getState()}catch(x){e=x.message};try{store.save()}catch{};console.log(e)`],
    { env: { ...process.env, WHATCHADOIN_STATE_PATH: corruptOnly }, encoding: 'utf-8' });
assert(/unreadable/.test(r.stdout), 'getState did not error: ' + r.stdout + r.stderr);
assert.strictEqual(fs.readFileSync(corruptOnly, 'utf-8'), 'not json', 'corrupt file replaced by default');
ok('fresh start on a corrupt file: tool calls error, file untouched');
// missing file still creates a default on first save
const p3 = path.join(tmp, 'missing', 'routine.json');
const r3 = spawnSync(process.execPath, ['--import', 'tsx', '-e',
    `const {store}=await import(${JSON.stringify(path.resolve('mcp-server/store.ts'))});store.getState();store.save()`],
    { env: { ...process.env, WHATCHADOIN_STATE_PATH: p3 }, encoding: 'utf-8' });
assert(fs.existsSync(p3) && JSON.parse(fs.readFileSync(p3, 'utf-8')).lineage, 'missing file path did not create a default with lineage: ' + r3.stderr);
ok('missing file still creates a default (with lineage)');

// ---------- F4 ----------
console.log('Test 4: F4 launch-chrome and bridge guards');
const { isSameOrigin, isSafeLaunch } = await import('../vite.config.ts');
const { stateProblem, stateJsonProblem } = await import('../src/utils/stateShape.ts');
assert(!isSafeLaunch('Default', '--renderer-cmd-prefix=calc'), 'flag url accepted');
assert(!isSafeLaunch('Default', 'file:///etc/passwd'), 'file url accepted');
assert(!isSafeLaunch('../x', 'https://a.com'), 'bad profile accepted');
assert(isSafeLaunch('Profile 1', 'https://example.com/x?y=1'), 'good url rejected');
assert(!isSameOrigin({ host: 'localhost:5174', origin: 'https://evil.example' }), 'cross-origin accepted');
assert(!isSameOrigin({ host: 'localhost:5174', referer: 'https://evil.example/p' }), 'cross referer accepted');
assert(!isSameOrigin({ host: 'localhost:5174', 'sec-fetch-site': 'cross-site' }), 'cross-site accepted');
assert(isSameOrigin({ host: 'localhost:5174', origin: 'http://localhost:5174' }), 'same origin rejected');
assert(isSameOrigin({ host: 'mac.local:5174', origin: 'http://mac.local:5174', 'sec-fetch-site': 'same-origin' }), 'LAN same origin rejected');
assert(isSameOrigin({ host: 'localhost:5174' }), 'plain no-header request (curl, MCP) rejected');
ok('helpers reject flags, bad profiles, cross-origin; accept same-origin and plain clients');

// One gate for every writer (plugin, dev server, MCP): they used to disagree (plugin + dev server took {revision, routines: []}).
{
    const whole = { ...createDefaultState(), revision: 1 };
    assert.equal(stateProblem(whole), null, 'default state is whole');
    assert.equal(stateProblem({ ...whole, plans: undefined, memos: whole.plans }), null, 'memos key (later rename) accepted');
    assert.equal(stateProblem({ revision: 1, routines: [] }), 'routines missing or empty');
    assert.equal(stateProblem({ ...whole, revision: undefined }), 'revision missing');
    assert.equal(stateProblem({ ...whole, tasks: {} }), 'tasks.quick not an array');
    assert.equal(stateProblem([]), 'not an object');
    assert.equal(stateJsonProblem('{"revision":'), 'not valid JSON');
    assert.equal(stateJsonProblem(JSON.stringify(whole)), null);
}
ok('one state gate: partial, empty or foreign payloads refused by every writer');
const base = process.env.SAFETY_BASE_URL; // optional live check: SAFETY_BASE_URL=http://localhost:5174
if (base) {
    const host = new URL(base).host;
    const bad = await fetch(`${base}/api/launch-chrome?url=--renderer-cmd-prefix%3Dtouch`);
    assert.strictEqual(bad.status, 400, 'live: flag url not rejected');
    const xo = await fetch(`${base}/api/state`, { headers: { Origin: 'https://evil.example' } });
    assert.strictEqual(xo.status, 403, 'live: cross-origin GET not rejected');
    const xp = await fetch(`${base}/api/state`, { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{}' });
    assert.strictEqual(xp.status, 403, 'live: cross-origin POST not rejected');
    const tp = await fetch(`${base}/api/state`, { method: 'POST', headers: { Origin: `http://${host}`, 'Content-Type': 'text/plain' }, body: '{}' });
    assert.strictEqual(tp.status, 403, 'live: non-JSON POST not rejected');
    const bp = await fetch(`${base}/api/state`, { method: 'POST', headers: { Origin: `http://${host}`, 'Content-Type': 'application/json' }, body: '{"x":1}' });
    assert.strictEqual(bp.status, 400, 'live: invalid state payload not rejected');
    const sc = await fetch(`${base}/api/sync-config`);
    if (sc.ok) assert(!('gistToken' in await sc.json()), 'live: token returned');
    ok('live server: 400/403/403/403/400 and no token in sync-config');
}

{ // a refused save says so once and stops (it used to re-queue the same revision every 200 ms, silently)
    seedFile(201, 'L2');
    refuseWrites = 1;
    storageManager.updateQuickTasks(p => [...p, task('refused')]);
    await sleep(1500);
    assert.equal(refuseWrites - 1, 1, `one attempt per revision, got ${refuseWrites - 1}`);
    const toasts = events.filter(e => e.type === 'app:toast');
    assert.equal(toasts.length, 1, 'one message');
    assert.match(toasts[0].init.detail.message, /not saved/i);
    refuseWrites = 0;
    storageManager.updateQuickTasks(p => [...p, task('after-fix')]); // a new edit (new revision) tries again
    await settle();
    assert(JSON.stringify(disk().tasks.quick).includes('after-fix'), 'next edit is written');
}
ok('refused save: one message, no retry loop for that revision; the next edit saves');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nAll ${passedCount()} data-safety checks passed.`);
process.exit(0);

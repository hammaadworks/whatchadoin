// The assistant's memo tools must really save (2026-12-07 audit: they reported success and wrote nothing).
import assert from 'node:assert/strict';

const mem = new Map<string, string>();
let disk: string | null = null;
let vaultNotes: Array<{ path: string; name: string; scopes: string[]; body: string }> | null = null;
(globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, key: () => null, length: 0 };
const vault = {
    list: async () => vaultNotes!.map(n => ({ path: n.path, name: n.name, scopes: n.scopes, ctime: 0, mtime: 0 })),
    read: async (p: string) => vaultNotes!.find(n => n.path === p)!.body,
    write: async (p: string, b: string) => { vaultNotes!.find(n => n.path === p)!.body = b; },
    create: async (r: { name: string; scopes: string[]; body?: string }) => { const path = `m/${r.name}.md`; vaultNotes!.push({ path, name: r.name, scopes: r.scopes, body: r.body || '' }); return path; },
    rename: async (p: string, name: string) => { const n = vaultNotes!.find(x => x.path === p)!; n.name = name; n.path = `m/${name}.md`; return n.path; },
    unlink: async (p: string) => { vaultNotes = vaultNotes!.filter(n => n.path !== p); },
};
(globalThis as any).window = {
    location: { hostname: 'plugin.invalid' }, addEventListener() {}, dispatchEvent: () => true,
    __WHATCHADOIN_HOST__: { read: async () => disk, write: async (j: string) => { disk = j; }, get memos() { return vaultNotes ? vault : undefined; } }
};
(globalThis as any).document = { addEventListener() {}, visibilityState: 'hidden' };
(globalThis as any).CustomEvent = class { constructor(public type: string) {} };

const { storageManager } = await import('../src/services/storageManager.ts');
const { createDefaultState } = await import('../src/types/schema.ts');
const T = await import('../src/services/memoTools.ts');
const st: any = createDefaultState(); st.routines[0].name = 'Trains';
storageManager.setState(st, false);
const r = { id: st.routines[0].id, name: 'Trains' };

// web app: JSON memos in the state
await T.createMemo(r, 'Plan', 'v1', false);
await T.createMemo(r, 'Life note', 'L', true);
assert.deepEqual((await T.readMemos(r)).map(m => [m.name, m.isLife]), [['Life note', true], ['Plan', false]], 'created memos are really saved and read back');
await T.editMemo(r, { name: 'plan', newName: 'Plan 2', content: 'v2' });
assert.equal(storageManager.getMemos(r.id).routineMemos[0]!.content, 'v2', 'edit saves');
assert.equal((await T.deleteMemo(r, { name: 'Plan 2' })).unlinkedOnly, false);
assert.equal(storageManager.getMemos(r.id).routineMemos.length, 0, 'delete removes');
await assert.rejects(() => T.editMemo(r, { name: 'nope' }), /not found/);

// plugin: vault notes, scoped like the Memo tab (life + this routine only)
vaultNotes = [{ path: 'm/Other.md', name: 'Other', scopes: ['100DREAM'], body: 'x' }];
await T.createMemo(r, 'Vault plan', 'body', false);
assert.deepEqual(vaultNotes.find(n => n.name === 'Vault plan')!.scopes, ['Trains'], 'vault memo scoped to the routine');
assert.deepEqual((await T.readMemos(r)).map(m => m.name), ['Vault plan'], 'other routines\' memos are not listed');
await T.editMemo(r, { name: 'Vault plan', content: 'new body' });
assert.equal(vaultNotes.find(n => n.name === 'Vault plan')!.body, 'new body');
assert.equal((await T.deleteMemo(r, { name: 'Vault plan' })).unlinkedOnly, true, 'vault delete only unlinks');
// the storage bridge maps only the old per-field keys; real settings such as the theme are kept (they used to vanish)
storageManager.getState();
localStorage.setItem('whatchadoin_theme', 'dark');
assert.equal(localStorage.getItem('whatchadoin_theme'), 'dark', 'theme choice persists');
localStorage.setItem('whatchadoin_quick_tasks', JSON.stringify([{ id: 'q1', name: 'bridged', completed: false }]));
assert.equal(storageManager.getState().tasks.quick[0]!.id, 'q1', 'old per-field keys still map onto the state');
// one counter model for app + MCP: a counter with no cadence rolls over daily (the copies used to disagree)
{
    const M = await import('../src/utils/counterModel.ts');
    const c: any = { id: 'c', name: 'x', targetCount: 10, lastActiveDate: '2026-12-01', todayCount: 4, backlog: 0, createdAt: 0 };
    const r1 = M.rolloverCounterIfNeeded(c, '2026-12-03');
    assert.deepEqual([r1.backlog, r1.pastDaysCount, r1.todayCount], [16, 2, 0], 'no cadence = daily: 6 short + 10 missed');
    assert.equal(M.getTargetForDate({ ...c, targetCount: undefined, target: 7 }, '2026-12-03'), 7, 'old `target` field still read');
    process.env.WHATCHADOIN_STATE_PATH = (await import('node:path')).join((await import('node:os')).tmpdir(), `wcd-memo-tools-${process.pid}.json`); // never the real file
    const H = await import('../mcp-server/handlers.ts');
    assert.equal(H.rolloverCounterIfNeeded, M.rolloverCounterIfNeeded, 'the MCP uses the same function');
}
console.log('verify-memo-tools: memo tools save in the web app and the vault');
process.exit(0);

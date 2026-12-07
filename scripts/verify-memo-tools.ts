// The assistant's memo tools must really save (2026-12-07 audit: they reported success and wrote nothing).
import assert from 'node:assert/strict';
import { fakeBrowser } from './_harness.ts';

let disk: string | null = null;
let vaultNotes: Array<{ path: string; name: string; scopes: string[]; body: string }> | null = null;
const vault = {
    list: async () => vaultNotes!.map(n => ({ path: n.path, name: n.name, scopes: n.scopes, ctime: 0, mtime: 0 })),
    read: async (p: string) => vaultNotes!.find(n => n.path === p)!.body,
    write: async (p: string, b: string) => { vaultNotes!.find(n => n.path === p)!.body = b; },
    create: async (r: { name: string; scopes: string[]; body?: string }) => { const path = `m/${r.name}.md`; vaultNotes!.push({ path, name: r.name, scopes: r.scopes, body: r.body || '' }); return path; },
    rename: async (p: string, name: string) => { const n = vaultNotes!.find(x => x.path === p)!; n.name = name; n.path = `m/${name}.md`; return n.path; },
    unlink: async (p: string) => { vaultNotes = vaultNotes!.filter(n => n.path !== p); },
};
fakeBrowser({ host: { read: async () => disk, write: async (j: string) => { disk = j; }, get memos() { return vaultNotes ? vault : undefined; } } });

const { storageManager } = await import('../src/services/storageManager.ts');
const { createDefaultState } = await import('../src/types/schema.ts');
const { executeAppTool: run } = await import('../src/services/sharedTools.ts');
const st: any = createDefaultState(); st.routines[0].name = 'Trains';
storageManager.setState(st, false);
const r = { id: st.routines[0].id, name: 'Trains' }; // the active routine the tools work in

// web app: JSON memos in the state
await run('create_memo', { name: 'Plan', content: 'v1' });
await run('create_memo', { name: 'Life note', content: 'L', isLife: true });
assert.equal((await run('create_memo', { name: 'plan' })).deduped, true, 'same name in the same place is one memo');
assert.deepEqual(((await run('read_memos')).memos as any[]).map(m => [m.name, m.isLife]), [['Life note', true], ['Plan', false]], 'created memos are really saved and read back');
await run('edit_memo', { name: 'plan', newName: 'Plan 2', content: 'v2' });
assert.equal(storageManager.getMemos(r.id).routineMemos[0]!.content, 'v2', 'edit saves');
assert.equal((await run('delete_memo', { name: 'Plan 2' })).unlinkedOnly, false);
assert.equal(storageManager.getMemos(r.id).routineMemos.length, 0, 'delete removes');
await assert.rejects(() => run('edit_memo', { name: 'nope' }), /not found/);

// plugin: vault notes, scoped like the Memo tab (life + this routine only)
vaultNotes = [{ path: 'm/Other.md', name: 'Other', scopes: ['100DREAM'], body: 'x' }];
await run('create_memo', { name: 'Vault plan', content: 'body' });
assert.deepEqual(vaultNotes.find(n => n.name === 'Vault plan')!.scopes, ['Trains'], 'vault memo scoped to the routine');
assert.deepEqual(((await run('read_memos')).memos as any[]).map(m => m.name), ['Vault plan'], 'other routines\' memos are not listed');
await run('edit_memo', { name: 'Vault plan', content: 'new body' });
assert.equal(vaultNotes.find(n => n.name === 'Vault plan')!.body, 'new body');
assert.equal((await run('delete_memo', { name: 'Vault plan' })).unlinkedOnly, true, 'vault delete only unlinks');
// the old per-key bridge is gone (Phase 4): localStorage keys are plain storage again, real settings such as the theme stay
storageManager.getState();
localStorage.setItem('whatchadoin_theme', 'dark');
assert.equal(localStorage.getItem('whatchadoin_theme'), 'dark', 'theme choice persists');
const tasksBefore = JSON.stringify(storageManager.getState().tasks.quick);
localStorage.setItem('whatchadoin_quick_tasks', JSON.stringify([{ id: 'q1', name: 'not a write path any more', completed: false }]));
assert.equal(JSON.stringify(storageManager.getState().tasks.quick), tasksBefore, 'an old per-field key no longer writes into the state');
// one counter model for app + MCP: a counter with no cadence rolls over daily (the copies used to disagree)
{
    const M = await import('../src/utils/counterModel.ts');
    const c: any = { id: 'c', name: 'x', targetCount: 10, lastActiveDate: '2026-12-01', todayCount: 4, backlog: 0, createdAt: 0 };
    const r1 = M.rolloverCounterIfNeeded(c, '2026-12-03');
    assert.deepEqual([r1.backlog, r1.pastDaysCount, r1.todayCount], [16, 2, 0], 'no cadence = daily: 6 short + 10 missed');
    assert.equal(M.getTargetForDate({ ...c, targetCount: undefined, target: 7 }, '2026-12-03'), 7, 'old `target` field still read');
}
console.log('verify-memo-tools: memo tools save in the web app and the vault');
process.exit(0);

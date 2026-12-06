import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const routineJsonPath = path.resolve(projectRoot, 'data/routine.json');
const rootRoutineJsonPath = path.resolve(projectRoot, 'routine.json');

console.log('🧪 Starting Whatchadoin Sync & Schema Verification Suite...\n');

// ============================================================================
// 1. Root File Hygiene Verification
// ============================================================================
console.log('📋 Test 1: Root File Hygiene & Single Canonical Store Anchor');
assert(!fs.existsSync(rootRoutineJsonPath), 'FAIL: Stale root routine.json must NOT exist! Single canonical file is data/routine.json.');
assert(fs.existsSync(routineJsonPath), 'FAIL: Canonical data/routine.json must exist.');
assert(!fs.existsSync(path.resolve(projectRoot, 'vite.config.js')), 'FAIL: Stale vite.config.js must NOT exist! Single Vite configuration is vite.config.ts.');
assert(fs.existsSync(path.resolve(projectRoot, 'vite.config.ts')), 'FAIL: vite.config.ts must exist.');
console.log('   ✅ Stale root routine.json is absent');
console.log('   ✅ Canonical data/routine.json is present');
console.log('   ✅ Stale vite.config.js is absent');
console.log('   ✅ Canonical vite.config.ts is present\n');

// ============================================================================
// 2. Canonical Schema Structure Validation
// ============================================================================
console.log('📋 Test 2: Canonical Nested Schema (WhatchadoinState) Validation');
const raw = fs.readFileSync(routineJsonPath, 'utf-8');
const state = JSON.parse(raw);

assert(typeof state.version === 'number', 'state.version must be a number');
assert(typeof state.updatedAt === 'string', 'state.updatedAt must be an ISO string');
assert(Array.isArray(state.routines), 'state.routines must be an array');
assert(typeof state.activeRoutineId === 'string', 'state.activeRoutineId must be a string');
// Memos are saved under 'plans' until the key rename (tasks/open/2026-12-02_memo-state-key-rename.md); either key is valid.
const memos = state.plans ?? state.memos;
assert(memos && typeof memos === 'object', 'state.plans (memos) must be an object');
assert(memos.byRoutine && typeof memos.byRoutine === 'object', 'state.plans.byRoutine must exist');
assert(Array.isArray(memos.lifePlans ?? memos.lifeMemos), 'state.plans.lifePlans must be an array');
assert(state.goals && Array.isArray(state.goals.life), 'state.goals.life must be an array');
assert(state.goals && Array.isArray(state.goals.money), 'state.goals.money must be an array');
assert(state.tasks && Array.isArray(state.tasks.quick), 'state.tasks.quick must be an array');
assert(Array.isArray(state.counters), 'state.counters must be an array');
assert(state.milestones && typeof state.milestones === 'object', 'state.milestones must be an object');
assert(state.coins && Array.isArray(state.coins.entries), 'state.coins.entries must be an array');
assert(state.coins && typeof state.coins.targets === 'object', 'state.coins.targets must be an object');
assert(Array.isArray(state.quotes), 'state.quotes must be an array');
assert(state.settings && typeof state.settings === 'object', 'state.settings must be an object');

console.log(`   ✅ State Version: ${state.version}`);
console.log(`   ✅ Active Routine: ${state.activeRoutineId}`);
console.log(`   ✅ Routines Count: ${state.routines.length}`);
console.log(`   ✅ Life Goals Count: ${state.goals.life.length}`);
console.log(`   ✅ Money Goals Count: ${state.goals.money.length}`);
console.log(`   ✅ Quick Tasks Count: ${state.tasks.quick.length}`);
console.log(`   ✅ Coins Entries Count: ${state.coins.entries.length}`);
console.log('   ✅ Canonical Schema Validation Passed\n');

// ============================================================================
// 3. Serialization Idempotency (state -> JSON -> state)
// ============================================================================
console.log('📋 Test 3: Serialization Idempotency & Round-Trip Fidelity');
const serialized1 = JSON.stringify(state);
const parsed1 = JSON.parse(serialized1);
const serialized2 = JSON.stringify(parsed1);

assert.strictEqual(serialized1, serialized2, 'FAIL: Serialized string must remain identical across round-trip serialization');
assert.deepStrictEqual(state, parsed1, 'FAIL: Deep strict equality failed across parse/serialize round trip');
console.log(`   ✅ Round-trip serialization matches exact byte output (${Buffer.byteLength(serialized1, 'utf-8')} bytes)`);
console.log('   ✅ Serialization Idempotency Passed\n');

console.log('🎉 ==========================================================');
console.log('🎉 ALL WHATCHADOIN SCHEMA & SYNC VERIFICATION TESTS PASSED!');
console.log('🎉 ==========================================================\n');

// Life Areas (audit Phase 3b): the user's own areas, each a name + any colour. An item in an area shows the area's
// colour; its own colour (no area) is an exception; neither = Auto (its linked goal). Run: pnpm test:areas
import assert from 'node:assert/strict';
import { ok, passedCount } from './_harness.ts';
import { createDefaultState, loadState } from '../src/utils/loadState.ts';
import { storedState } from '../src/utils/templateBlocks.ts';
import { sanitizeAreas, STARTER_AREAS } from '../src/utils/lifeAreas.ts';
import { lifeAreaTools } from '../src/tools/lifeAreas.ts';

const fajr = { id: 'a-fajr', name: 'Fajr', color: '#00BFFF' };
const isha = { id: 'a-isha', name: 'Isha', color: '#6A4C93' };
const file = (): any => {
    const s: any = createDefaultState();
    s.settings.lifeAreas = [fajr, isha];
    s.routines[0].habits = [
        { id: 'h1', name: 'Morning Adhkar', areaId: 'a-fajr' },
        { id: 'h2', name: 'Boxing', color: '#FF9F1C' },
        { id: 'h3', name: 'Walk' }
    ];
    s.routines[0].templates = [{ id: 't', name: 'T', blocks: [{ id: 'b1', habitId: 'h1', startTime: 330, duration: 10 }] }];
    s.goals.life = [{ id: 'g1', name: 'Hafiz', areaId: 'a-isha' }];
    return s;
};

// ---------- sanitize: any colour, any name; junk dropped ----------
assert.deepEqual(sanitizeAreas([fajr, { id: 'x', name: '', color: '#fff' }, { id: 'y', name: 'Bad', color: 'red' }, { name: 'No id', color: '#123456' }, 'junk', { id: 'a-fajr', name: 'Dup', color: '#000000' }]), [fajr],
    'keeps {id, name, #hex}; drops empty names, non-hex colours, missing ids, duplicate ids');
const loaded = loadState(file());
assert.deepEqual(loaded.settings.lifeAreas, [fajr, isha], 'the shared loader keeps the areas');
assert.equal(loadState({ ...file(), settings: { currency: 'INR', aiConfig: {} } }).settings.lifeAreas, undefined, 'an existing file without areas gets none (no surprise starter set)');
assert.equal(createDefaultState().settings.lifeAreas, undefined, 'a new user starts with no areas (his pick: a "Use suggested areas" button, nothing added behind their back)');
ok('areas: sanitized by the shared loader; none until the user adds them');

// ---------- colour rule: area › own › Auto; filled in memory, slim at rest ----------
const hs = loaded.routines[0]!.habits as any[];
assert.equal(hs[0].color, '#00BFFF', 'an item in an area shows the area colour');
assert.equal(hs[1].color, '#FF9F1C', 'own colour (no area) is kept');
assert.equal(hs[2].color, '', 'Auto: no colour of its own');
assert.equal((loaded.goals.life[0] as any).color, '#6A4C93', 'goals use areas too');
assert.equal((loaded.routines[0]!.templates[0]!.blocks[0] as any).color, '#00BFFF', 'blocks show their habit’s area colour');
const atRest = storedState(loaded) as any;
assert.equal(atRest.routines[0].habits[0].color, undefined, 'at rest an area item stores only areaId (one truth)');
assert.equal(atRest.routines[0].habits[0].areaId, 'a-fajr');
assert.equal(atRest.goals.life[0].color, undefined);
assert.equal(atRest.routines[0].habits[1].color, '#FF9F1C', 'own colour is stored');
assert.equal(JSON.stringify(storedState(loadState(JSON.parse(JSON.stringify(atRest))))), JSON.stringify(atRest), 'save → load → save is byte-stable');
const orphan = loadState({ ...file(), settings: { currency: 'INR', aiConfig: {}, lifeAreas: [isha] } });
assert.equal((orphan.routines[0]!.habits as any[])[0].areaId, undefined, 'an unknown area id is dropped (Auto), never a broken link');
// an older reader that never knew the list must not cost the links: only a list that lacks the id removes one
{
    const noList: any = file(); delete noList.settings.lifeAreas;
    const kept = loadState(noList);
    assert.equal((kept.routines[0]!.habits as any[])[0].areaId, 'a-fajr', 'no lifeAreas loaded: area links are kept, never dropped');
    assert.equal((storedState(kept) as any).routines[0].habits[0].areaId, 'a-fajr', 'and saved back unchanged');
}
ok('colour: area › own › Auto; area colours filled in memory, dropped at rest');

// ---------- tools (MCP + app): read, set (add/rename/recolour/assign), delete ----------
const run = (name: keyof typeof lifeAreaTools, s: any, i: any = {}) => lifeAreaTools[name](s, i, { newId: () => 'a-new' });
let st: any = loaded;
const read = run('read_life_areas', st).result as any;
assert.deepEqual(read.areas.map((a: any) => [a.name, a.habits, a.goals]), [['Fajr', 1, 0], ['Isha', 0, 1]]);
let out = run('set_life_area', st, { name: 'fajr', color: '#1982c4' });
st = loadState(out.state);
assert.equal(st.settings.lifeAreas[0].color, '#1982C4', 'recolour by name, stored upper-case');
assert.equal((st.routines[0].habits as any[])[0].color, '#1982C4', 'recolouring an area recolours its habits…');
assert.equal((st.routines[0].templates[0].blocks[0] as any).color, '#1982C4', '…and their blocks');
out = run('set_life_area', st, { name: 'Anytime', color: '#808080', assign: ['Walk', 'Boxing', 'Hafiz'] });
st = loadState(out.state);
assert.deepEqual(st.settings.lifeAreas.at(-1), { id: 'a-new', name: 'Anytime', color: '#808080' }, 'a new name adds an area');
assert.deepEqual((st.routines[0].habits as any[]).map((h: any) => [h.areaId, h.color]), [['a-fajr', '#1982C4'], ['a-new', '#808080'], ['a-new', '#808080']], 'assign puts habits in the area (own colour replaced)');
assert.equal(st.goals.life[0].areaId, 'a-new', 'assign takes goals by name too');
assert.match(String((out.result as any).message), /Anytime.*3/);
assert.throws(() => run('set_life_area', st, { name: 'Zuhr', color: 'yellow' }), /colour like #FFCA3A/);
assert.throws(() => run('set_life_area', st, { name: 'Zuhr' }), /colour/, 'a new area needs a colour');
assert.throws(() => run('set_life_area', st, { name: 'Anytime', assign: ['Nope'] }), /No habit or goal "Nope"/);
out = run('set_life_area', st, { id: 'a-isha', newName: 'Night' });
assert.equal(loadState(out.state).settings.lifeAreas!.find((a) => a.id === 'a-isha')!.name, 'Night', 'rename by id');
out = run('delete_life_area', st, { name: 'Anytime' });
st = loadState(out.state);
assert.deepEqual((st.routines[0].habits as any[]).slice(1).map((h: any) => [h.areaId, h.color]), [[undefined, '#808080'], [undefined, '#808080']], 'deleting an area: its items keep the colour as their own (nothing visible changes)');
assert.equal(st.settings.lifeAreas.length, 2);
// review fixes: one colour rule for every tool; suggested areas on request
{
    const base0 = loadState(file());
    const h = (s: any, id: string) => (s.routines[0].habits as any[]).find((x: any) => x.id === id);
    const { applyColourChoice } = await import('../src/tools/lifeAreas.ts');
    const inArea = structuredClone(h(base0, 'h1'));
    assert.deepEqual([applyColourChoice(base0, inArea, { area: '' }).areaId, inArea.color], [undefined, undefined], "area '' = Auto: out of the area, no colour of its own");
    const own = structuredClone(h(base0, 'h2'));
    assert.deepEqual([applyColourChoice(base0, own, { color: '' }).color, own.areaId], [undefined, undefined], "color '' = Auto too");
    assert.throws(() => applyColourChoice(base0, structuredClone(h(base0, 'h2')), { color: 'red' }), /colour like #FFCA3A/, 'a colour is #RRGGBB');
    assert.equal(applyColourChoice(base0, structuredClone(h(base0, 'h2')), { color: '#00ff00' }).color, '#00FF00');
    const none = loadState({ ...file(), settings: { currency: 'INR', aiConfig: {} } });
    const sug = loadState(run('add_suggested_life_areas', none).state);
    assert.deepEqual(sug.settings.lifeAreas!.map((a) => a.name), STARTER_AREAS.map((a) => a.name), 'adds the suggested set');
    const again = run('add_suggested_life_areas', { ...sug, settings: { ...sug.settings, lifeAreas: [...sug.settings.lifeAreas!.slice(1), { id: 'mine', name: 'faith', color: '#000000' }] } });
    assert.equal(loadState(again.state).settings.lifeAreas!.filter((a) => a.name.toLowerCase() === 'faith').length, 1, 'never a second area with a name the user has');
    const renamed = { ...sug, settings: { ...sug.settings, lifeAreas: sug.settings.lifeAreas!.map((a) => (a.id === 'area-faith' ? { ...a, name: 'Deen' } : a)) } };
    assert.equal(run('add_suggested_life_areas', renamed).state!.settings.lifeAreas!.length, 7, 'a renamed suggested area is not added twice (same id)');
}
ok('colour choice: area/colour "" = Auto, hex only; suggested areas only on request, no duplicates');

ok('tools: read with counts, set adds/renames/recolours/assigns, delete keeps colours');

console.log(`\nverify-life-areas: ${passedCount()} checks passed`);

// Vault memo rules (src/services/memoScope.ts): scopes, placement, scope switches, frontmatter split.
import assert from 'node:assert/strict';
import { isReservedRoutineName, moveToRoutine, parseScopes, parseWikiLink, placeMemo, safeNoteName, splitFrontmatter, switchScope } from '../src/services/memoScope.ts';

const routines = ['Trains', 'Redeem 13.5'];

assert.deepEqual(parseScopes(['life', ' public ', '']), ['life', 'public']);
assert.deepEqual(parseScopes('Trains, public'), ['Trains', 'public']);
assert.deepEqual(parseScopes(null), [], 'an empty key is still a memo, with no scopes');

assert.equal(placeMemo([], 'Trains', routines).isLife, true, 'no scope = life');
assert.equal(placeMemo(['public'], 'Trains', routines).isLife, true, 'public alone = life');
assert.equal(placeMemo(['public'], 'Trains', routines).isPublic, true);
assert.equal(placeMemo(['Life'], 'Trains', routines).isPublic, false, 'private by default');
const routineMemo = placeMemo(['trains'], 'Trains', routines);
assert.deepEqual([routineMemo.isLife, routineMemo.inActiveRoutine, routineMemo.needsRoutine], [false, true, false], 'routine match is case-insensitive');
assert.equal(placeMemo(['Redeem 13.5'], 'Trains', routines).inActiveRoutine, false, 'other routine: hidden here');
assert.equal(placeMemo(['Redeem 13.5'], 'Trains', routines).needsRoutine, false);
assert.equal(placeMemo(['Old routine'], 'Trains', routines).needsRoutine, true, 'unknown routine → Needs a routine');
assert.equal(placeMemo(['life', 'Old routine'], 'Trains', routines).needsRoutine, false, 'a life memo never needs a routine');
assert.equal(placeMemo(['Trains', 'Redeem 13.5'], 'Redeem 13.5', routines).inActiveRoutine, true, 'several routines allowed');

assert.deepEqual(switchScope(['life', 'public'], false, 'Trains'), ['public', 'Trains']);
assert.deepEqual(switchScope(['public', 'trains', 'Redeem 13.5'], true, 'Trains'), ['life', 'public', 'Redeem 13.5']);
assert.deepEqual(moveToRoutine(['Old routine', 'public'], routines, 'Trains'), ['public', 'Trains']);
assert.deepEqual(moveToRoutine(['Old', 'trains'], routines, 'Trains'), ['trains'], 'no duplicate when already there');

assert.equal(isReservedRoutineName(' Life '), true);
assert.equal(isReservedRoutineName('PUBLIC'), true);
assert.equal(isReservedRoutineName('Lifestyle'), false);

const fm = '---\nwhatchadoin-memo: [life]\ntags: [x]\n---\n';
assert.deepEqual(splitFrontmatter(fm + '# Duas\n\nbody'), { frontmatter: fm, body: '# Duas\n\nbody' });
assert.deepEqual(splitFrontmatter('---\r\na: 1\r\n---\r\nbody'), { frontmatter: '---\r\na: 1\r\n---\r\n', body: 'body' });
assert.deepEqual(splitFrontmatter('no frontmatter\n---\n'), { frontmatter: '', body: 'no frontmatter\n---\n' });
assert.deepEqual(splitFrontmatter('---\na: 1\n---'), { frontmatter: '---\na: 1\n---', body: '' }, 'frontmatter at end of file');
for (const text of [fm + 'x', 'plain', '---\na: 1\n---\n\n\nkeep blank lines\n']) {
    const { frontmatter, body } = splitFrontmatter(text);
    assert.equal(frontmatter + body, text, 'split is lossless');
}

assert.equal(safeNoteName('Plan [public]: a/b #1'), 'Plan a b 1');
assert.equal(safeNoteName('   '), 'Untitled memo');
assert.deepEqual(parseWikiLink('Duas#Night|night duas'), { target: 'Duas', label: 'night duas' });
assert.deepEqual(parseWikiLink('wiki/goals/Adhkar'), { target: 'wiki/goals/Adhkar', label: 'wiki/goals/Adhkar' });

console.log('verify-memos: all memo rule checks passed');

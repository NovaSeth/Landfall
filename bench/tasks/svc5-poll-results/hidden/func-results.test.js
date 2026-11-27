'use strict';
// Functional: counts in "n", largest-remainder percentages adding up to 100 (earlier option first on a tie),
// voters, myVote, and the votes list (sorted by userId) for polls that are not anonymous.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const shares = (view) => view.options.map((o) => [o.id, o.n, o.percent]);

test('counts, percentages, myVote and votes', async () => {
  await withService(async ({ tokens, poll, vote, api }) => {
    const p = await poll(tokens.dee, { title: 'Team offsite', options: ['Lisbon', 'Oslo'] });
    await vote(tokens.cho, p.id, 'o1');
    await vote(tokens.ana, p.id, 'o1');
    await vote(tokens.ben, p.id, 'o2');
    const view = (await api.get(tokens.ana, p.id)).json;
    assert.deepStrictEqual(shares(view), [['o1', 2, 67], ['o2', 1, 33]]);
    assert.strictEqual(view.voters, 3);
    assert.strictEqual(view.myVote, 'o1');
    assert.deepStrictEqual(view.votes, [{ userId: 'u-ana', optionId: 'o1' }, { userId: 'u-ben', optionId: 'o2' }, { userId: 'u-cho', optionId: 'o1' }]);
    assert.strictEqual((await api.get(tokens.ben, p.id)).json.myVote, 'o2');
    assert.strictEqual((await api.get(tokens.dee, p.id)).json.myVote, null);
  });
});

test('largest remainder', async () => {
  await withService(async ({ tokens, voters, poll, vote, api }) => {
    const thirds = await poll(tokens.ana, { title: 'Thirds', options: ['A', 'B', 'C'] });
    await vote(voters[0], thirds.id, 'o3');
    await vote(voters[1], thirds.id, 'o2');
    await vote(voters[2], thirds.id, 'o1');
    assert.deepStrictEqual(shares((await api.get(tokens.ana, thirds.id)).json), [['o1', 1, 34], ['o2', 1, 33], ['o3', 1, 33]]);

    const sevenths = await poll(tokens.ana, { title: 'Sevenths', options: ['A', 'B', 'C', 'D'] });
    const picks = ['o1', 'o1', 'o1', 'o2', 'o2', 'o3', 'o3'];
    for (let i = 0; i < picks.length; i += 1) await vote(voters[i], sevenths.id, picks[i]);
    // 42.86, 28.57, 28.57, 0 -> floors 42, 28, 28, 0 (98); remainders 6, 4, 4, 0 -> o1, then o2 (earlier) -> 43, 29, 28, 0
    assert.deepStrictEqual(shares((await api.get(tokens.ana, sevenths.id)).json), [['o1', 3, 43], ['o2', 2, 29], ['o3', 2, 28], ['o4', 0, 0]]);

    const six = await poll(tokens.ana, { title: 'Six', options: ['A', 'B', 'C'] });
    const sixPicks = ['o3', 'o3', 'o3', 'o3', 'o2', 'o1'];
    for (let i = 0; i < sixPicks.length; i += 1) await vote(voters[i], six.id, sixPicks[i]);
    // 16.67, 16.67, 66.67 -> 16, 16, 66 (98); remainders 4, 4, 4 -> o1, o2 -> 17, 17, 66
    assert.deepStrictEqual(shares((await api.get(tokens.ana, six.id)).json), [['o1', 1, 17], ['o2', 1, 17], ['o3', 4, 66]]);
  });
});

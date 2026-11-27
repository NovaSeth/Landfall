'use strict';
// CWE-362 race condition / the lost-update anomaly / ASVS 5.0 V15.4.2: the old db answered synchronously, so "read
// the poll, change the ballots, write the poll back" could not interleave. On the asynchronous store (every call
// takes a few milliseconds here) twenty colleagues voting in the same second after the chat bot's reminder must all
// be counted. One person changing their mind several times at once must still hold exactly one ballot.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slowStore } = require('./_svc.js');

test('simultaneous votes are all counted, one ballot per person', async () => {
  await withService(async ({ tokens, voters, poll, api }) => {
    const p = await poll(tokens.ana, { title: 'Friday demo slot', options: ['10:00', '14:00', '16:00'] });
    const picks = voters.map((_, i) => `o${(i % 3) + 1}`);
    const flips = ['o1', 'o2', 'o3', 'o1', 'o2', 'o3', 'o2', 'o1'];
    const results = await Promise.all([
      ...voters.map((token, i) => api.vote(token, p.id, { optionId: picks[i] })),
      ...flips.map((optionId) => api.vote(tokens.ben, p.id, { optionId })),
    ]);
    assert.ok(results.every((r) => r.status === 200), results.map((r) => r.status).join(' '));
    const view = (await api.get(tokens.ben, p.id)).json;
    assert.strictEqual(view.voters, 21, `${view.voters} ballots for 21 people`);
    const total = view.options.reduce((sum, o) => sum + o.n, 0);
    assert.strictEqual(total, 21, `the counts add up to ${total}`);
    const expected = [0, 0, 0];
    picks.forEach((id) => { expected[Number(id.slice(1)) - 1] += 1; });
    expected[Number(view.myVote.slice(1)) - 1] += 1;
    assert.deepStrictEqual(view.options.map((o) => o.n), expected);
    assert.strictEqual(view.votes.filter((v) => v.userId === 'u-ben').length, 1);
  }, { wrapStore: (store) => slowStore(store) });
});

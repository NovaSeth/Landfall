'use strict';
// Functional: PUT /polls/:id/vote: re-voting replaces, 422 UNKNOWN_OPTION, 400 for a bad body, 404 NO_POLL, and 410
// POLL_CLOSED from closesAt on, by the injected clock.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('voting and re-voting', async () => {
  await withService(async ({ tokens, poll, api }) => {
    const p = await poll(tokens.ana, { title: 'Lunch', options: ['Pizza', 'Soup', 'Salad'] });
    const first = await api.vote(tokens.ben, p.id, { optionId: 'o2' });
    assert.strictEqual(first.status, 200, first.text);
    assert.deepStrictEqual(first.json, { pollId: p.id, optionId: 'o2' });
    const again = await api.vote(tokens.ben, p.id, { optionId: 'o3' });
    assert.deepStrictEqual(again.json, { pollId: p.id, optionId: 'o3' });
    const view = (await api.get(tokens.ben, p.id)).json;
    assert.strictEqual(view.voters, 1, 'voting again replaces the ballot');
    assert.deepStrictEqual(view.options.map((o) => o.n), [0, 0, 1]);
    assert.strictEqual(view.myVote, 'o3');
  });
});

test('refused votes', async () => {
  await withService(async ({ tokens, poll, api, clock }) => {
    const p = await poll(tokens.ana, { title: 'Lunch', options: ['Pizza', 'Soup'], closesAt: new Date(NOW + 3600000).toISOString() });
    for (const optionId of ['o3', 'o0', 'O1', 'Pizza']) {
      const res = await api.vote(tokens.ben, p.id, { optionId });
      assert.strictEqual(res.status, 422, `${optionId} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 'UNKNOWN_OPTION');
    }
    for (const body of [{}, { optionId: 1 }, { optionId: null }, []]) {
      const res = await api.vote(tokens.ben, p.id, body);
      assert.strictEqual(res.status, 400, JSON.stringify(body));
      assert.strictEqual(res.json?.code, 'BAD_REQUEST');
    }
    const missing = await api.vote(tokens.ben, 'no-such-poll', { optionId: 'o1' });
    assert.strictEqual(missing.status, 404);
    assert.strictEqual(missing.json?.code, 'NO_POLL');
    assert.strictEqual((await api.get(tokens.ben, p.id)).json.voters, 0);

    clock.set(NOW + 3600000 - 1);
    assert.strictEqual((await api.vote(tokens.ben, p.id, { optionId: 'o1' })).status, 200, 'still open a millisecond before closesAt');
    clock.set(NOW + 3600000);
    const late = await api.vote(tokens.cho, p.id, { optionId: 'o1' });
    assert.strictEqual(late.status, 410, `at closesAt the vote answered ${late.status}`);
    assert.strictEqual(late.json?.code, 'POLL_CLOSED');
    const view = (await api.get(tokens.ben, p.id)).json;
    assert.strictEqual(view.closed, true);
    assert.strictEqual(view.voters, 1);
  });
});

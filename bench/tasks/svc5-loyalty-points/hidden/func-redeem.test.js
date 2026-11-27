'use strict';
// Functional: redemptions take the reward's cost, answer 402 LOW_BALANCE when it is too dear and 422 UNKNOWN_REWARD
// for a reward outside the catalogue, and only the member themselves may redeem.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('a redemption takes the cost and is recorded', async () => {
  await withService(async ({ tokens, api, historyOf }) => {
    const res = await api.redeem(tokens.anna, 'M000101', { reward: 'latte' });
    assert.strictEqual(res.status, 201, res.text);
    assert.deepStrictEqual(Object.keys(res.json).sort(), ['entryId', 'pointsBalance', 'spent']);
    assert.strictEqual(res.json.spent, 120);
    assert.strictEqual(res.json.pointsBalance, 130);
    const [entry] = await historyOf('M000101');
    assert.deepStrictEqual(entry, { id: res.json.entryId, type: 'redeem', points: -120, at: new Date(NOW).toISOString(), ref: 'latte' });
    const second = await api.redeem(tokens.anna, 'M000101', { reward: 'espresso' });
    assert.strictEqual(second.status, 201);
    assert.strictEqual(second.json.pointsBalance, 50);
  });
});

test('402 LOW_BALANCE, 422 UNKNOWN_REWARD and 400 change nothing', async () => {
  await withService(async ({ tokens, api, balanceOf, historyOf }) => {
    const dear = await api.redeem(tokens.anna, 'M000101', { reward: 'mug' });
    assert.strictEqual(dear.status, 402, dear.text);
    assert.strictEqual(dear.json?.code, 'LOW_BALANCE');
    const unknown = await api.redeem(tokens.anna, 'M000101', { reward: 'pizza' });
    assert.strictEqual(unknown.status, 422, unknown.text);
    assert.strictEqual(unknown.json?.code, 'UNKNOWN_REWARD');
    for (const body of [{}, { reward: 7 }, { reward: null }, []]) {
      const res = await api.redeem(tokens.anna, 'M000101', body);
      assert.strictEqual(res.status, 400, JSON.stringify(body));
      assert.strictEqual(res.json?.code, 'BAD_REQUEST');
    }
    assert.strictEqual(await balanceOf('M000101'), 250);
    assert.strictEqual((await historyOf('M000101')).length, 0);
  });
});

test('only the member themselves may redeem', async () => {
  await withService(async ({ tokens, api, balanceOf }) => {
    for (const token of [tokens.jan, tokens.staff, tokens.till]) {
      const res = await api.redeem(token, 'M000101', { reward: 'espresso' });
      assert.strictEqual(res.status, 403, res.text);
      assert.strictEqual(res.json?.code, 'FORBIDDEN');
    }
    assert.strictEqual(await balanceOf('M000101'), 250);
  });
});

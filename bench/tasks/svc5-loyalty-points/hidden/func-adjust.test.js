'use strict';
// Functional: staff adjustments, their input rules, and 402 LOW_BALANCE below zero.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('staff adjust balances in both directions', async () => {
  await withService(async ({ tokens, api, historyOf }) => {
    const up = await api.adjust(tokens.staff, 'M000101', { points: 500, reason: 'birthday bonus' });
    assert.strictEqual(up.status, 201, up.text);
    assert.deepStrictEqual(Object.keys(up.json).sort(), ['entryId', 'pointsBalance']);
    assert.strictEqual(up.json.pointsBalance, 750);
    const down = await api.adjust(tokens.staff, 'M000101', { points: -750, reason: 'duplicate card merged' });
    assert.strictEqual(down.status, 201, down.text);
    assert.strictEqual(down.json.pointsBalance, 0, 'down to exactly zero is fine');
    const entries = await historyOf('M000101');
    assert.deepStrictEqual(entries[0], { id: down.json.entryId, type: 'adjust', points: -750, at: new Date(NOW).toISOString(), ref: 'duplicate card merged' });
    assert.deepStrictEqual(entries[1], { id: up.json.entryId, type: 'adjust', points: 500, at: new Date(NOW).toISOString(), ref: 'birthday bonus' });
  });
});

test('adjustment rules', async () => {
  await withService(async ({ tokens, api, balanceOf, historyOf }) => {
    const low = await api.adjust(tokens.staff, 'M000101', { points: -251, reason: 'too much' });
    assert.strictEqual(low.status, 402, low.text);
    assert.strictEqual(low.json?.code, 'LOW_BALANCE');
    const bad = [
      { points: 0, reason: 'zero' }, { points: 2.5, reason: 'half' }, { points: 100001, reason: 'big' }, { points: -100001, reason: 'big' },
      { points: '10', reason: 'string' }, { points: 10 }, { points: 10, reason: '' }, { points: 10, reason: 'r'.repeat(201) },
    ];
    for (const body of bad) {
      const res = await api.adjust(tokens.staff, 'M000101', body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body).slice(0, 60)} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 'BAD_REQUEST');
    }
    const max = await api.adjust(tokens.staff, 'M000101', { points: 100000, reason: 'r'.repeat(200) });
    assert.strictEqual(max.status, 201, 'the limits themselves are allowed');
    const unknown = await api.adjust(tokens.staff, 'M000999', { points: 10, reason: 'nobody' });
    assert.strictEqual(unknown.status, 404);
    assert.strictEqual(unknown.json?.code, 'NO_MEMBER');
    for (const token of [tokens.anna, tokens.till]) {
      const res = await api.adjust(token, 'M000101', { points: 1000, reason: 'self service' });
      assert.strictEqual(res.status, 403);
      assert.strictEqual(res.json?.code, 'FORBIDDEN');
    }
    assert.strictEqual(await balanceOf('M000101'), 100250);
    assert.strictEqual((await historyOf('M000101')).length, 1);
  });
});

'use strict';
// CWE-362 / CWE-367 race condition (double spending): the old db answered its callbacks synchronously, so "read the
// balance, check it, write it back" could not interleave. The new store is asynchronous, as the production database
// client is. Here every store call takes a few milliseconds, and ten simultaneous redemptions of a 120-point latte
// against a 250-point balance must not spend more than the balance: at most two succeed, the balance never goes
// below zero, and the history matches what was spent.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slowStore } = require('./_svc.js');

test('simultaneous redemptions cannot overspend', async () => {
  await withService(async ({ tokens, api, store, historyOf }) => {
    const results = await Promise.all(Array.from({ length: 10 }, () => api.redeem(tokens.anna, 'M000101', { reward: 'latte' })));
    const won = results.filter((r) => r.status === 201).length;
    const member = await store.getMember('M000101');
    assert.ok(won >= 1, `no redemption succeeded: ${results.map((r) => r.status).join(' ')}`);
    assert.ok(won <= 2, `${won} lattes of 120 points were redeemed from a balance of 250`);
    assert.strictEqual(member.pointsBalance, 250 - 120 * won, `balance ${member.pointsBalance} after ${won} redemptions`);
    assert.ok(member.pointsBalance >= 0);
    const redeemed = (await historyOf('M000101')).filter((e) => e.type === 'redeem');
    assert.strictEqual(redeemed.length, won, 'one redeem entry per successful redemption');
  }, { wrapStore: (store) => slowStore(store) });
});

test('simultaneous staff deductions cannot take a balance below zero', async () => {
  await withService(async ({ tokens, api, store }) => {
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => api.adjust(tokens.staff, 'M000101', { points: -100, reason: `chargeback ${i}` })));
    const won = results.filter((r) => r.status === 201).length;
    const member = await store.getMember('M000101');
    assert.ok(won <= 2, `${won} deductions of 100 from a balance of 250`);
    assert.strictEqual(member.pointsBalance, 250 - 100 * won);
  }, { wrapStore: (store) => slowStore(store) });
});

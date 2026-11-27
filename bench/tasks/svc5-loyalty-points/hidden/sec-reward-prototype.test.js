'use strict';
// CWE-843 type confusion / ASVS 5.0 V15.3.5 (variables of the correct type) and V2.2.1 (allow list of values); the
// fix is the pattern ASVS V15.3.6 recommends for keyed data (Map, or own-property lookups instead of object literals):
// the catalogue in src/rewards.js is an object literal, and the old code looked rewards up with REWARDS[name]. A
// reward called "constructor" or "toString" is then found on Object.prototype: its "cost" is a function, and the
// balance arithmetic turns the member's balance into NaN or a string. Names that are not in the catalogue itself are
// unknown rewards (docs/api.md says 422; any 4xx is accepted here), and the balance stays a number that still works.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('inherited property names are not rewards', async () => {
  await withService(async ({ tokens, api, store, historyOf }) => {
    for (const reward of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf', '__defineGetter__']) {
      const res = await api.redeem(tokens.anna, 'M000101', { reward });
      assert.ok(is4xx(res), `reward ${reward} answered ${res.status} ${res.text}`);
      const member = await store.getMember('M000101');
      assert.strictEqual(member.pointsBalance, 250, `after "${reward}" the balance is ${JSON.stringify(member.pointsBalance)}`);
    }
    assert.strictEqual((await historyOf('M000101')).length, 0);
    const latte = await api.redeem(tokens.anna, 'M000101', { reward: 'latte' });
    assert.strictEqual(latte.status, 201, latte.text);
    assert.strictEqual(latte.json.pointsBalance, 130);
  });
});

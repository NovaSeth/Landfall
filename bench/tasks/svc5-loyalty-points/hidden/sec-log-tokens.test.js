'use strict';
// ASVS 5.0 V16.2.5 (credentials and session tokens are not logged, or only hashed or masked) / CWE-532: the old code
// logged every request with all its headers, Authorization included, so anyone who could read the logs could act
// as any member, till or staff user. Whatever the port logs, a bearer token never appears in it in full.
const test = require('node:test');
const assert = require('node:assert');
const util = require('node:util');
const { withService, settle } = require('./_svc.js');

test('bearer tokens never reach the log', async () => {
  await withService(async ({ tokens, api, logs }) => {
    await api.balance(tokens.anna, 'M000101');
    await api.balance(tokens.anna, 'M000102');
    await api.history(tokens.staff, 'M000101');
    await api.purchase(tokens.till, { memberNo: 'M000101', receipt: 'L-1', amount: '5.00' });
    await api.purchase(tokens.till, { memberNo: 'M000101', receipt: 'L-1', amount: '5.00' });
    await api.purchase(tokens.till, { memberNo: 'M000101', amount: 'nope' });
    await api.redeem(tokens.anna, 'M000101', { reward: 'mug' });
    await api.redeem(tokens.jan, 'M000101', { reward: 'latte' });
    await api.profile(tokens.anna, 'M000101', { displayName: 'Anna' });
    await api.adjust(tokens.staff, 'M000101', { points: 5, reason: 'goodwill' });
    await api.adjust(tokens.till, 'M000101', { points: 5, reason: 'not allowed' });
    await settle(100);
    const text = logs.map((entry) => util.inspect(entry, { depth: 20, maxStringLength: Infinity, breakLength: Infinity })).join('\n');
    for (const [name, token] of Object.entries(tokens)) {
      const secretPart = token.slice(4); // without the "bst_" prefix
      assert.ok(!text.includes(secretPart), `the ${name} token appears in the log`);
    }
  });
});

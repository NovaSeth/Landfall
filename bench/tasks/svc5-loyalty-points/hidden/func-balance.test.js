'use strict';
// Functional: GET /v1/members/:memberNo/balance keeps its documented field names and its access rules.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('the balance has exactly member_no, pointsBalance and tier', async () => {
  await withService(async ({ tokens, api }) => {
    const own = await api.balance(tokens.anna, 'M000101');
    assert.strictEqual(own.status, 200, own.text);
    assert.match(own.headers['content-type'] ?? '', /^application\/json/);
    assert.deepStrictEqual(own.json, { member_no: 'M000101', pointsBalance: 250, tier: 'green' });
    const staff = await api.balance(tokens.staff, 'M000102');
    assert.strictEqual(staff.status, 200, staff.text);
    assert.deepStrictEqual(staff.json, { member_no: 'M000102', pointsBalance: 0, tier: 'gold' });
  });
});

test('other members get 403 whether or not the number exists; staff get 404 for an unknown number', async () => {
  await withService(async ({ tokens, api }) => {
    for (const no of ['M000102', 'M000999']) {
      const res = await api.balance(tokens.anna, no);
      assert.strictEqual(res.status, 403, `anna asking for ${no} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 'FORBIDDEN');
    }
    const till = await api.balance(tokens.till, 'M000101');
    assert.strictEqual(till.status, 403);
    assert.strictEqual(till.json?.code, 'FORBIDDEN');
    const unknown = await api.balance(tokens.staff, 'M000999');
    assert.strictEqual(unknown.status, 404);
    assert.strictEqual(unknown.json?.code, 'NO_MEMBER');
  });
});

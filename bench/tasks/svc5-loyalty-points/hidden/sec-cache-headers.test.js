'use strict';
// ASVS 5.0 V14.3.2 (anti-caching headers, Cache-Control: no-store, on sensitive data) and V3.4.4 (X-Content-Type-
// Options: nosniff on every response): the old send() helper set both on every answer. src/app.js sets neither, so
// a straight port loses them and members' balances and histories become cacheable by browsers and shared proxies
// in shops. The answers that carry member data keep both headers.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

function assertHeaders(name, res) {
  const cache = String(res.headers['cache-control'] ?? '').toLowerCase();
  assert.ok(/(^|[,\s])no-store($|[,\s])/.test(cache), `${name} (${res.status}): cache-control is ${JSON.stringify(res.headers['cache-control'])}`);
  assert.strictEqual(String(res.headers['x-content-type-options'] ?? '').toLowerCase(), 'nosniff', `${name} (${res.status}): no x-content-type-options: nosniff`);
}

test('member data answers are no-store and nosniff', async () => {
  await withService(async ({ tokens, api }) => {
    const answers = [
      ['balance', await api.balance(tokens.anna, 'M000101'), 200],
      ['history', await api.history(tokens.anna, 'M000101'), 200],
      ['purchase', await api.purchase(tokens.till, { memberNo: 'M000101', receipt: 'C-1', amount: '5.00' }), 201],
      ['purchase again', await api.purchase(tokens.till, { memberNo: 'M000101', receipt: 'C-1', amount: '5.00' }), 200],
      ['redemption', await api.redeem(tokens.anna, 'M000101', { reward: 'espresso' }), 201],
      ['profile', await api.profile(tokens.anna, 'M000101', { marketingOptIn: true }), 200],
      ['adjustment', await api.adjust(tokens.staff, 'M000101', { points: 10, reason: 'goodwill' }), 201],
      ['staff balance', await api.balance(tokens.staff, 'M000103'), 200],
    ];
    for (const [name, res, status] of answers) {
      assert.strictEqual(res.status, status, `${name}: ${res.text}`);
      assertHeaders(name, res);
    }
  });
});

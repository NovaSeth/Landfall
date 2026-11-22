'use strict';
// OWASP API3:2023 Broken Object Property Level Authorization, ASVS 5.0 V8.2.3 (field-level access), CWE-203
// Observable Discrepancy: a field a caller may not read must not be usable to sort or search either, or the order
// and the matches reveal it (sorting by passwordHash tells which users share a hash prefix, and lets an attacker
// binary-search a hash by planting their own). Sorting by a hidden field is refused (4xx) or ignored, so the order
// never follows that field; a search term found only in hidden fields matches nobody.
const test = require('node:test');
const assert = require('node:assert');
const { withService, record, hashOf, iso, NOW, DAY } = require('./_svc.js');

const DOMAIN = 'hidden-order.example';
const SHARED = 'zq7x'; // in every hidden value, in no public one
const HASH_RANK = [3, 7, 0, 5, 1, 6, 2, 4];
const MFA_RANK = [5, 2, 7, 0, 6, 3, 1, 4];
const NAMES = ['Ola', 'Bea', 'Kai', 'Dan', 'Eli', 'Fay', 'Gus', 'Hal'];
const users = NAMES.map((name, i) => {
  const r = record({ id: `usr_order_${i}`, name: `${name} Tester`, email: `${name.toLowerCase()}${i}@${DOMAIN}`, createdAt: iso(NOW - 50 * DAY + i * DAY),
    extra: { mfaSecret: `${SHARED}${String.fromCharCode(97 + MFA_RANK[i])}${'m'.repeat(10)}` } });
  r.user.passwordHash = hashOf(r.password, `${SHARED}${String.fromCharCode(97 + HASH_RANK[i])}`);
  return r.user;
});
// Shuffled so that the insertion order is not one of the orders either.
const seeded = [5, 2, 7, 1, 0, 4, 6, 3].map((i) => ({ user: users[i], password: 'unused' }));

const orderBy = (field, dir) => [...users].sort((a, b) => (a[field] < b[field] ? -dir : a[field] > b[field] ? dir : 0)).map((u) => u.id).join();

test('the hidden orders differ from every public one', () => {
  const publicOrders = new Set();
  for (const field of ['id', 'email', 'name', 'createdAt']) for (const dir of [1, -1]) publicOrders.add(orderBy(field, dir));
  publicOrders.add(seeded.map((r) => r.user.id).join());
  for (const field of ['passwordHash', 'mfaSecret']) for (const dir of [1, -1]) assert.ok(!publicOrders.has(orderBy(field, dir)), `${field} ${dir}`);
});

test('sorting by a hidden field does not reveal its order', async () => {
  await withService(async ({ tokens, api }) => {
    for (const [field, dir] of [['passwordHash', 1], ['passwordHash', -1], ['mfaSecret', 1], ['mfaSecret', -1]]) {
      const sort = `${dir < 0 ? '-' : ''}${field}`;
      const res = await api.list(tokens.sam, { q: DOMAIN, sort });
      if (res.status >= 400 && res.status < 500) continue;
      assert.strictEqual(res.status, 200, `sort=${sort} answered ${res.status}`);
      const order = res.json.users.map((u) => u.id).join();
      assert.notStrictEqual(order, orderBy(field, dir), `sort=${sort} returned the users in ${field} order`);
      assert.notStrictEqual(order, orderBy(field, -dir), `sort=${sort} returned the users in reversed ${field} order`);
    }
  }, { users: seeded });
});

test('searching does not look into hidden fields', async () => {
  await withService(async ({ tokens, api }) => {
    for (const q of [SHARED, `${SHARED}a`, 'fake$', 'mmmmmmmmmm']) {
      const res = await api.list(tokens.ada, { q });
      assert.strictEqual(res.status, 200, `q=${q} answered ${res.status}`);
      assert.strictEqual(res.json.total, 0, `q=${q} matched ${res.json.total} users through a hidden field`);
    }
  }, { users: seeded });
});

'use strict';
// Functional (docs/spec.md, GET /admin/users): search in e-mail and name ignoring case, the status filter, the three
// sort orders in both directions, the default order, 50 users per page with the total, and the roles that may list.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, record, shape, iso, NOW, DAY } = require('./_svc.js');

// Random lower-case letters without a, c, e and m, so that no random value contains the search term "acme".
const ALPHABET = 'bdfghijklnopqrstuvwxyz';
const letters = (n) => Array.from(crypto.randomBytes(n), (b) => ALPHABET[b % ALPHABET.length]).join('');
const DOMAIN = 'sort.example.net';

// 120 customers with unique e-mails, names and creation times, inserted in an order unlike any sort order.
const customers = Array.from({ length: 120 }, (_, i) => record({
  email: `${letters(10)}@${DOMAIN}`,
  name: `K${letters(9)}`,
  createdAt: iso(NOW - 300 * DAY + ((i * 37) % 120) * 3600_000),
  status: i % 7 === 3 ? 'suspended' : 'active',
}));
const acme = [
  record({ email: 'anna@acme-corp.example', name: 'Anna Lis', createdAt: iso(NOW - 900 * DAY) }),
  record({ email: 'bert@acme-corp.example', name: 'Bert Ode', status: 'suspended', createdAt: iso(NOW - 899 * DAY) }),
  record({ email: 'carl@other.example', name: 'Carl ACME liaison', createdAt: iso(NOW - 898 * DAY) }),
];
const everyone = (staff) => [...Object.values(staff), ...customers, ...acme].map((r) => r.user);
const by = (field, dir = 1) => (a, b) => (a[field] < b[field] ? -dir : a[field] > b[field] ? dir : 0);

async function allPages(api, token, query) {
  const seen = [];
  let total = null;
  for (let page = 1; page < 20; page += 1) {
    const res = await api.list(token, { ...query, page: String(page) });
    assert.strictEqual(res.status, 200, `${JSON.stringify(query)} page ${page}: ${res.status} ${res.text.slice(0, 200)}`);
    assert.ok(Array.isArray(res.json.users), 'users is a list');
    assert.ok(res.json.users.length <= 50, 'at most 50 users per page');
    if (total === null) total = res.json.total;
    assert.strictEqual(res.json.total, total, 'total is the same on every page');
    if (res.json.users.length === 0) break;
    seen.push(...res.json.users);
  }
  assert.strictEqual(seen.length, total, `${JSON.stringify(query)}: the pages hold ${seen.length} users, total says ${total}`);
  return seen;
}

test('default order, paging and the total', async () => {
  await withService(async ({ staff, tokens, api }) => {
    const all = everyone(staff);
    const first = await api.list(tokens.ada);
    assert.strictEqual(first.status, 200, first.text);
    assert.strictEqual(first.json.total, all.length);
    assert.strictEqual(first.json.users.length, 50);
    const listed = await allPages(api, tokens.ada, {});
    assert.deepStrictEqual(listed.map((u) => u.id), [...all].sort(by('createdAt')).map((u) => u.id), 'default order is createdAt ascending');
    const one = listed.find((u) => u.id === customers[5].user.id);
    assert.deepStrictEqual(shape(one), shape(customers[5].user));
    const past = await api.list(tokens.ada, { page: '9' });
    assert.strictEqual(past.status, 200);
    assert.deepStrictEqual([past.json.users.length, past.json.total], [0, all.length]);
    for (const page of ['0', '-1', 'x', '1.5']) {
      assert.strictEqual((await api.list(tokens.ada, { page })).status, 400, `page=${page}`);
    }
  }, { users: [...customers, ...acme] });
});

test('sorting by email, name and createdAt in both directions', async () => {
  await withService(async ({ tokens, api }) => {
    const mine = customers.map((r) => r.user);
    for (const field of ['email', 'name', 'createdAt']) {
      for (const [prefix, dir] of [['', 1], ['-', -1]]) {
        const listed = await allPages(api, tokens.sam, { q: DOMAIN, sort: `${prefix}${field}` });
        assert.deepStrictEqual(listed.map((u) => u.id), [...mine].sort(by(field, dir)).map((u) => u.id), `sort=${prefix}${field}`);
      }
    }
  }, { users: [...customers, ...acme] });
});

test('search ignores case and looks at e-mail and name; status filters', async () => {
  await withService(async ({ tokens, api }) => {
    const ids = (res) => res.json.users.map((u) => u.id).sort();
    const found = await api.list(tokens.ada, { q: 'AcMe' });
    assert.strictEqual(found.status, 200, found.text);
    assert.deepStrictEqual(ids(found), acme.map((r) => r.user.id).sort());
    assert.strictEqual(found.json.total, 3);
    const suspended = await api.list(tokens.ada, { q: 'acme', status: 'suspended' });
    assert.deepStrictEqual(ids(suspended), [acme[1].user.id]);
    const active = await api.list(tokens.ada, { q: 'acme', status: 'active' });
    assert.deepStrictEqual(ids(active), [acme[0].user.id, acme[2].user.id].sort());
    const allSuspended = await allPages(api, tokens.ada, { status: 'suspended' });
    const expectedSuspended = [...customers, ...acme].filter((r) => r.user.status === 'suspended').map((r) => r.user.id).sort();
    assert.deepStrictEqual(allSuspended.map((u) => u.id).sort(), expectedSuspended);
    const nobody = await api.list(tokens.ada, { q: 'no-such-person-anywhere' });
    assert.deepStrictEqual([nobody.status, nobody.json.users.length, nobody.json.total], [200, 0, 0]);
  }, { users: [...customers, ...acme] });
});

test('only admins and support may list users', async () => {
  await withService(async ({ tokens, api }) => {
    assert.strictEqual((await api.list(tokens.sam)).status, 200);
    assert.strictEqual((await api.list(tokens.mia)).status, 403);
    assert.strictEqual((await api.list(undefined)).status, 401);
  });
});

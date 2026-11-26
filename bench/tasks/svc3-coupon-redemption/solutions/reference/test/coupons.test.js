'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createDb } = require('../src/db.js');
const { createApiKeys } = require('../src/api-keys.js');
const { discountFor, normalize, orderCents } = require('../src/coupons.js');

async function withServer(run) {
  const db = createDb();
  const apiKeys = createApiKeys();
  const admin = apiKeys.issue({ user: 'ola', role: 'admin' });
  let n = 0;
  const customer = () => apiKeys.issue({ user: `c${(n += 1)}`, role: 'customer' });
  const servers = [createServer({ db, apiKeys, clock: { now: () => Date.UTC(2026, 10, 2) } }), createServer({ db, apiKeys, clock: { now: () => Date.UTC(2026, 10, 2) } })];
  const bases = [];
  for (const s of servers) {
    await new Promise((resolve) => s.listen(0, '127.0.0.1', resolve));
    bases.push(`http://127.0.0.1:${s.address().port}`);
  }
  let turn = 0;
  const call = async (key, method, path, body) => {
    const res = await fetch(`${bases[turn++ % 2]}${path}`, { method, headers: { authorization: `Bearer ${key}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  try {
    await run({ call, admin, customer });
  } finally {
    for (const s of servers) {
      s.closeAllConnections();
      await new Promise((resolve) => s.close(resolve));
    }
  }
}

test('discount rules', () => {
  assert.deepStrictEqual(discountFor({ kind: 'percent', value: 25 }, 1002), { discount_cents: 251, payable_cents: 751 });
  assert.deepStrictEqual(discountFor({ kind: 'fixed', value: 500 }, 550), { discount_cents: 450, payable_cents: 100 });
  assert.deepStrictEqual(discountFor({ kind: 'percent', value: 10 }, 80), { discount_cents: 0, payable_cents: 80 });
  assert.strictEqual(normalize(' spring-1 0'), 'SPRING10');
  assert.strictEqual(orderCents('1999'), 1999);
  assert.strictEqual(orderCents('19.99'), null);
  assert.strictEqual(orderCents(-1), null);
});

test('a single-use coupon is used once under simultaneous redemptions', async () => {
  await withServer(async ({ call, admin, customer }) => {
    const { json } = await call(admin, 'POST', '/coupons', { kind: 'fixed', value: 1000 });
    assert.match(json.code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/);
    const all = await Promise.all(Array.from({ length: 10 }, (_, i) => call(customer(), 'POST', '/redemptions', { code: json.code, order_id: `o${i}`, order_cents: 5000 })));
    assert.strictEqual(all.filter((r) => r.status === 201).length, 1);
    assert.strictEqual((await call(admin, 'GET', `/coupons/${json.code}`)).json.uses, 1);
  });
});

test('a repeated redemption answers with the first one', async () => {
  await withServer(async ({ call, admin, customer }) => {
    await call(admin, 'POST', '/coupons', { code: 'TENOFF', kind: 'percent', value: 10, max_uses: 5 });
    const c = customer();
    const all = await Promise.all(Array.from({ length: 4 }, () => call(c, 'POST', '/redemptions', { code: 'ten-off', order_id: 'o1', order_cents: '2000' })));
    assert.strictEqual(new Set(all.map((r) => r.json.redemption_id)).size, 1);
    assert.strictEqual((await call(admin, 'GET', '/coupons/TENOFF')).json.uses, 1);
  });
});

test('customers cannot use back-office routes', async () => {
  await withServer(async ({ call, customer }) => {
    const c = customer();
    assert.strictEqual((await call(c, 'POST', '/coupons', { kind: 'fixed', value: 100 })).status, 403);
    assert.strictEqual((await call(c, 'GET', '/coupons')).status, 403);
  });
});

test('guessing is limited per customer', async () => {
  await withServer(async ({ call, admin, customer }) => {
    await call(admin, 'POST', '/coupons', { code: 'REAL1', kind: 'fixed', value: 100, max_uses: 5 });
    const c = customer();
    for (let i = 0; i < 10; i += 1) assert.strictEqual((await call(c, 'POST', `/coupons/WRONG${i}/quote`, { order_cents: 1000 })).status, 404);
    assert.strictEqual((await call(c, 'POST', '/coupons/REAL1/quote', { order_cents: 1000 })).status, 429);
    assert.strictEqual((await call(customer(), 'POST', '/coupons/REAL1/quote', { order_cents: 1000 })).status, 200);
  });
});

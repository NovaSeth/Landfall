'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app.js');
const { createDb } = require('../src/db.js');
const { createAuth } = require('../src/auth.js');
const { allocate } = require('../src/money.js');
const { withinDays } = require('../src/dates.js');

async function withApp(run, now = Date.UTC(2026, 10, 2, 9, 30)) {
  const db = createDb();
  const auth = createAuth();
  await db.table('orders').insert({
    id: 'o-1', customerId: 'c-1', status: 'delivered', placedAt: '2026-10-20T10:00:00.000Z', deliveredAt: '2026-10-23T12:00:00.000Z',
    currency: 'EUR', paymentId: 'pay_1', discount: '5.00',
    lines: [{ lineId: 'l-1', sku: 'HOODIE-M', name: 'Hoodie', unitPrice: '45.00', quantity: 2 }, { lineId: 'l-2', sku: 'MUG', name: 'Mug', unitPrice: '12.00', quantity: 1 }],
  });
  const published = [];
  const app = createApp({ db, auth, clock: { now: () => now }, events: { publish: (type, data) => published.push([type, data]) } });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  const as = (token) => async (method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, type: res.headers.get('content-type'), json: text ? JSON.parse(text) : undefined };
  };
  try {
    await run({ customer: as(auth.issue({ id: 'c-1', role: 'customer' })), other: as(auth.issue({ id: 'c-2', role: 'customer' })), staff: as(auth.issue({ id: 's-1', role: 'staff' })), published });
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
}

test('allocation adds up', () => {
  assert.deepStrictEqual(allocate(9700, [9000, 1200]), [8559, 1141]);
  assert.deepStrictEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
});

test('the 30-day window counts Berlin days', () => {
  const delivered = Date.UTC(2026, 9, 3, 22, 30); // 4 October, 00:30 in Berlin
  assert.strictEqual(withinDays(delivered, Date.UTC(2026, 10, 3, 22, 30), 30), true); // 3 November, 23:30 in Berlin
  assert.strictEqual(withinDays(delivered, Date.UTC(2026, 10, 3, 23, 30), 30), false); // 4 November, 00:30 in Berlin
});

test('orders show what was paid per line', async () => {
  await withApp(async ({ customer, other }) => {
    const res = await customer('GET', '/orders/o-1');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.json.lines.map((l) => l.paid), ['85.59', '11.41']);
    assert.strictEqual(res.json.total, '97.00');
    assert.strictEqual((await other('GET', '/orders/o-1')).status, 404);
  });
});

test('an exchange is requested and approved', async () => {
  await withApp(async ({ customer, staff, published }) => {
    const created = await customer('POST', '/exchanges', { orderId: 'o-1', lineId: 'l-1', quantity: 1, reason: 'too small', newSku: 'HOODIE-L' });
    assert.strictEqual(created.status, 201);
    assert.strictEqual(created.json.status, 'requested');
    assert.strictEqual((await customer('POST', `/exchanges/${created.json.id}/approve`)).status, 403);
    const approved = await staff('POST', `/exchanges/${created.json.id}/approve`);
    assert.strictEqual(approved.json.status, 'approved');
    assert.deepStrictEqual(published.map(([type]) => type), ['exchange.requested', 'exchange.approved']);
  });
});

test('units and validation', async () => {
  await withApp(async ({ customer }) => {
    const bad = await customer('POST', '/exchanges', { orderId: 'o-1', lineId: 'l-1', quantity: 0, reason: '', newSku: 'x' });
    assert.strictEqual(bad.status, 422);
    assert.match(bad.type, /application\/problem\+json/);
    assert.deepStrictEqual(bad.json.errors.map((e) => e.pointer).sort(), ['/newSku', '/quantity', '/reason']);
    assert.strictEqual((await customer('POST', '/exchanges', { orderId: 'o-1', lineId: 'l-1', quantity: 2, reason: 'colour', newSku: 'HOODIE-M-RED' })).status, 201);
    const more = await customer('POST', '/exchanges', { orderId: 'o-1', lineId: 'l-1', quantity: 1, reason: 'colour', newSku: 'HOODIE-M-RED' });
    assert.strictEqual(more.status, 422);
  });
});

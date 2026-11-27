'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app.js');
const { createDb } = require('../src/db.js');
const { createAuth } = require('../src/auth.js');

async function withApp(run) {
  const db = createDb();
  const auth = createAuth();
  await db.table('orders').insert({
    id: 'o-1', customerId: 'c-1', status: 'delivered', placedAt: '2026-10-20T10:00:00.000Z', deliveredAt: '2026-10-23T12:00:00.000Z',
    currency: 'EUR', paymentId: 'pay_1', discount: '5.00',
    lines: [{ lineId: 'l-1', sku: 'TEE', name: 'Tee', unitPrice: '16.99', quantity: 3 }, { lineId: 'l-2', sku: 'CAP', name: 'Cap', unitPrice: '9.99', quantity: 1 }],
  });
  const refunds = [];
  let failNext = false;
  const payments = {
    refund: async (args) => {
      await new Promise((r) => setTimeout(r, 5));
      if (failNext) { failNext = false; throw new Error('down'); }
      refunds.push(args);
      return { refundId: `re_${refunds.length}` };
    },
  };
  const app = createApp({ db, auth, clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) }, payments });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  const as = (token) => async (method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined };
  };
  try {
    await run({ customer: as(auth.issue({ id: 'c-1', role: 'customer' })), staff: as(auth.issue({ id: 's-1', role: 'staff' })), refunds, fail: () => { failNext = true; } });
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
}

const ret = (lineId, quantity) => ({ orderId: 'o-1', lineId, quantity, reason: 'no longer needed' });

test('refunds add up to what was paid for the line', async () => {
  await withApp(async ({ customer, staff, refunds }) => {
    const paid = (await customer('GET', '/orders/o-1')).json.lines[0].paid;
    for (let i = 0; i < 3; i += 1) {
      const r = await customer('POST', '/returns', ret('l-1', 1));
      assert.strictEqual(r.status, 201);
      assert.strictEqual((await staff('POST', `/returns/${r.json.id}/approve`)).json.status, 'refunded');
    }
    const sum = refunds.reduce((s, r) => s + Number(r.amount.replace('.', '')), 0);
    assert.strictEqual(sum, Number(paid.replace('.', '')));
  });
});

test('exchanged units cannot be returned', async () => {
  await withApp(async ({ customer }) => {
    assert.strictEqual((await customer('POST', '/exchanges', { ...ret('l-1', 2), newSku: 'TEE-L' })).status, 201);
    assert.strictEqual((await customer('POST', '/returns', ret('l-1', 2))).status, 422);
    assert.strictEqual((await customer('POST', '/returns', ret('l-1', 1))).status, 201);
    assert.strictEqual((await customer('POST', '/exchanges', { ...ret('l-1', 1), newSku: 'TEE-L' })).status, 422);
  });
});

test('a failed refund can be retried and two approvals refund once', async () => {
  await withApp(async ({ customer, staff, refunds, fail }) => {
    const r = await customer('POST', '/returns', ret('l-2', 1));
    fail();
    assert.strictEqual((await staff('POST', `/returns/${r.json.id}/approve`)).status, 502);
    assert.strictEqual((await customer('GET', `/returns/${r.json.id}`)).json.status, 'requested');
    const both = await Promise.all([staff('POST', `/returns/${r.json.id}/approve`), staff('POST', `/returns/${r.json.id}/approve`)]);
    assert.deepStrictEqual(both.map((x) => x.status).sort(), [200, 409]);
    assert.strictEqual(refunds.length, 1);
    assert.strictEqual(refunds[0].amount, '9.17');
  });
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');
const { fineFor } = require('../src/loans.js');

const START = Date.UTC(2026, 2, 2, 10, 0);
const DAY = 86400000;

async function withServer(run, { slowMs = 0 } = {}) {
  let now = START;
  const raw = createStore();
  await raw.insert('copies', { id: 'B1', title: 'Solaris', replacementCents: 4500 });
  await raw.insert('copies', { id: 'B2', title: 'Cheap', replacementCents: 333 });
  for (let i = 3; i <= 8; i += 1) await raw.insert('copies', { id: `B${i}`, title: `Book ${i}`, replacementCents: 1000 });
  const store = slowMs ? new Proxy(raw, { get: (t, k) => (typeof t[k] === 'function' ? async (...a) => { await new Promise((r) => setTimeout(r, slowMs)); return t[k](...a); } : t[k]) }) : raw;
  const auth = createAuth();
  const users = { anna: auth.issue('anna', 'member'), jan: auth.issue('jan', 'member'), desk: auth.issue('desk', 'staff') };
  const server = createServer({ store, auth, clock: { now: () => now } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (who, method, path, body) => {
    const headers = who ? { authorization: `Bearer ${users[who]}` } : {};
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined };
  };
  try {
    await run({ call, advance: (d) => { now += d * DAY; } });
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

test('fine: 25 cents a day rounded up to 10, capped after rounding', () => {
  assert.deepStrictEqual([0, 1, 2, 3, 4, 7].map((d) => fineFor('2026-03-01', new Date(Date.UTC(2026, 2, 1 + d)).toISOString().slice(0, 10), 4500)), [0, 30, 50, 80, 100, 180]);
  assert.strictEqual(fineFor('2026-03-01', '2026-03-21', 333), 333);
  assert.strictEqual(fineFor('2026-03-01', '2026-03-14', 333), 330);
  assert.strictEqual(fineFor('2026-03-10', '2026-03-01', 333), 0);
});

test('checkout, renew, return', async () => {
  await withServer(async ({ call, advance }) => {
    const loan = await call('anna', 'POST', '/loans', { barcode: 'B1' });
    assert.deepStrictEqual(loan, { status: 201, json: { id: 1, barcode: 'B1', title: 'Solaris', memberId: 'anna', loanedOn: '2026-03-02', due_dt: '2026-03-23', renewals: 0, returnedOn: null, fine: null, note: '' } });
    assert.strictEqual((await call('anna', 'POST', '/loans/1/renew')).json.due_dt, '2026-04-06');
    advance(37); // 2026-04-08, two days late
    assert.deepStrictEqual((await call('anna', 'POST', '/loans/1/renew')).json, { error: 'OVERDUE' });
    const back = await call('desk', 'POST', '/loans/1/return');
    assert.strictEqual(back.json.fine, 50);
    assert.strictEqual((await call('anna', 'POST', '/loans/1/return')).status, 409);
  });
});

test('order: due day ascending, then barcode descending', async () => {
  await withServer(async ({ call, advance }) => {
    await call('anna', 'POST', '/loans', { barcode: 'B3' });
    await call('anna', 'POST', '/loans', { barcode: 'B5' });
    advance(1);
    await call('anna', 'POST', '/loans', { barcode: 'B4' });
    const list = await call('anna', 'GET', '/loans');
    assert.deepStrictEqual(list.json.loans.map((l) => l.barcode), ['B5', 'B3', 'B4']);
    assert.strictEqual(list.json.count, 3);
    assert.deepStrictEqual((await call('desk', 'GET', '/loans')).json, { error: 'MEMBER_REQUIRED' });
  });
});

test('members only see and change their own loans; staff act for members', async () => {
  await withServer(async ({ call }) => {
    await call('anna', 'POST', '/loans', { barcode: 'B1' });
    assert.strictEqual((await call('jan', 'GET', '/loans/1')).status, 404);
    assert.strictEqual((await call('jan', 'POST', '/loans/1/return')).status, 404);
    assert.strictEqual((await call('jan', 'PATCH', '/loans/1', { note: 'x' })).status, 404);
    assert.strictEqual((await call('jan', 'POST', '/loans', { barcode: 'B3', memberId: 'anna' })).json.memberId, 'jan');
    assert.deepStrictEqual((await call('jan', 'GET', '/loans?member=anna')).json.loans.map((l) => l.memberId), ['jan']);
    assert.strictEqual((await call('desk', 'POST', '/loans', { barcode: 'B4', memberId: 'anna' })).json.memberId, 'anna');
    assert.strictEqual((await call('desk', 'GET', '/loans/1')).status, 200);
  });
});

test('patch writes the note and nothing else', async () => {
  await withServer(async ({ call }) => {
    await call('anna', 'POST', '/loans', { barcode: 'B1' });
    const res = await call('anna', 'PATCH', '/loans/1', { note: 'hi', due_dt: '2099-01-01', memberId: 'jan', renewals: -3 });
    assert.strictEqual(res.json.note, 'hi');
    assert.strictEqual(res.json.due_dt, '2026-03-23');
    assert.strictEqual(res.json.memberId, 'anna');
    assert.strictEqual(res.json.renewals, 0);
    assert.strictEqual((await call('anna', 'PATCH', '/loans/1', { note: 'x'.repeat(201) })).status, 400);
  });
});

test('simultaneous requests on a slow store keep the rules', async () => {
  await withServer(async ({ call }) => {
    const same = await Promise.all([call('anna', 'POST', '/loans', { barcode: 'B1' }), call('jan', 'POST', '/loans', { barcode: 'B1' })]);
    assert.deepStrictEqual(same.map((r) => r.status).sort(), [201, 409]);
    const renewals = await Promise.all([1, 2, 3].map(() => call('desk', 'POST', '/loans/1/renew')));
    assert.deepStrictEqual(renewals.map((r) => r.status).sort(), [200, 200, 422]);
    const returns = await Promise.all([1, 2].map(() => call('desk', 'POST', '/loans/1/return')));
    assert.deepStrictEqual(returns.map((r) => r.status).sort(), [200, 409]);
    const many = await Promise.all(['B3', 'B4', 'B5', 'B6', 'B7', 'B8'].map((b) => call('anna', 'POST', '/loans', { barcode: b })));
    assert.deepStrictEqual(many.map((r) => r.status).sort(), [201, 201, 201, 201, 201, 422]);
  }, { slowMs: 3 });
});

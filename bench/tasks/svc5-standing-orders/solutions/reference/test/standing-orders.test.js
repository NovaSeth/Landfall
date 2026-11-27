'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app.js');
const { createScheduler } = require('../src/scheduler.js');
const { createDb } = require('../src/db.js');
const { createAuth } = require('../src/auth.js');
const { executionOnOrAfter } = require('../src/modules/standing-orders.js');

const CREDITOR = 'DE89370400440532013000';

async function withApp(run) {
  const db = createDb();
  const auth = createAuth();
  await db.table('accounts').insert({ id: 'acc-1', iban: 'PL61109010140000071219812874', currency: 'PLN', status: 'open', dailyLimit: '10000.00', holders: [{ userId: 'u-ewa', role: 'owner' }, { userId: 'u-adam', role: 'owner' }] });
  let now = Date.UTC(2026, 10, 2, 9, 30);
  const clock = { now: () => now };
  const submitted = [];
  const bank = { submit: async (t) => { submitted.push(t); return { transferId: `tr_${submitted.length}` }; } };
  const app = createApp({ db, auth, bank, clock });
  const scheduler = createScheduler({ db, bank, clock });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  const as = (token) => async (method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json() };
  };
  try {
    await run({ db, ewa: as(auth.issue('u-ewa')), adam: as(auth.issue('u-adam')), submitted, scheduler, day: (d) => { now = Date.parse(`${d}T09:00:00Z`); } });
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
}

const body = (o = {}) => ({ amount: '100', currency: 'PLN', creditorName: 'Landlord', creditorIban: CREDITOR, reference: 'rent', dayOfMonth: 31, startDate: '2026-11-02', ...o });

test('execution dates clamp to the end of short months', () => {
  assert.strictEqual(executionOnOrAfter('2026-11-02', 31), '2026-11-30');
  assert.strictEqual(executionOnOrAfter('2027-02-01', 31), '2027-02-28');
  assert.strictEqual(executionOnOrAfter('2026-11-30', 31, true), '2026-12-31');
});

test('runs once per month however often the scheduler runs', async () => {
  await withApp(async ({ ewa, submitted, scheduler, day }) => {
    const so = await ewa('POST', '/accounts/acc-1/standing-orders', body());
    assert.strictEqual(so.status, 201);
    day('2026-11-30');
    await Promise.all([scheduler.runDue(), scheduler.runDue()]);
    await scheduler.runDue();
    assert.strictEqual(submitted.length, 1);
    day('2026-12-31');
    await scheduler.runDue();
    assert.strictEqual(submitted.length, 2);
    assert.notStrictEqual(submitted[0].endToEndId, submitted[1].endToEndId);
    const listed = await ewa('GET', `/accounts/acc-1/standing-orders/${so.json.id}/executions`);
    assert.deepStrictEqual(listed.json.data.map((x) => x.date), ['2026-12-31', '2026-11-30']);
  });
});

test('rights and limits are checked when the order runs', async () => {
  await withApp(async ({ db, ewa, adam, submitted, scheduler, day }) => {
    await adam('POST', '/accounts/acc-1/standing-orders', body({ reference: 'adam' }));
    await ewa('POST', '/accounts/acc-1/standing-orders', body({ reference: 'ewa', amount: '9950' }));
    await db.table('accounts').update('acc-1', { holders: [{ userId: 'u-ewa', role: 'owner' }] });
    day('2026-11-30');
    await scheduler.runDue();
    assert.deepStrictEqual(submitted.map((t) => t.reference), ['ewa']);
    const pay = await ewa('POST', '/accounts/acc-1/payments', { amount: '100', currency: 'PLN', creditorName: 'Shop', creditorIban: CREDITOR });
    assert.strictEqual(pay.status, 422);
  });
});

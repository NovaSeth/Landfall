'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app.js');
const { createScheduler } = require('../src/scheduler.js');
const { createDb } = require('../src/db.js');
const { createAuth } = require('../src/auth.js');
const { parseAmount, parseIban, bankDay } = require('../src/banking.js');

const ACCOUNT = { id: 'acc-1', iban: 'PL61109010140000071219812874', currency: 'PLN', status: 'open', dailyLimit: '10000.00', holders: [{ userId: 'u-ewa', role: 'owner' }, { userId: 'u-jan', role: 'viewer' }] };
const CREDITOR = 'DE89370400440532013000';

async function withApp(run) {
  const db = createDb();
  const auth = createAuth();
  await db.table('accounts').insert(ACCOUNT);
  let now = Date.UTC(2026, 10, 2, 9, 30);
  const clock = { now: () => now };
  const submitted = [];
  const bank = { submit: async (t) => { submitted.push(t); return { transferId: `tr_${submitted.length}` }; } };
  const app = createApp({ db, auth, bank, clock });
  const scheduler = createScheduler({ db, bank, clock });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  const as = (token) => async (method, path, body, headers = {}) => {
    const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json() };
  };
  try {
    await run({ ewa: as(auth.issue('u-ewa')), jan: as(auth.issue('u-jan')), submitted, scheduler, advance: (ms) => { now += ms; } });
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
}

test('helpers', () => {
  assert.strictEqual(parseAmount('125.5'), 12550);
  assert.strictEqual(parseAmount('1e3'), null);
  assert.strictEqual(parseAmount('0.00'), null);
  assert.strictEqual(parseIban('de89 3704 0044 0532 0130 00'), CREDITOR);
  assert.strictEqual(parseIban('DE89370400440532013001'), null);
  assert.strictEqual(bankDay(Date.UTC(2026, 10, 30, 23, 30)), '2026-12-01');
});

test('a payment for today is executed at once, a later one by the scheduler', async () => {
  await withApp(async ({ ewa, jan, submitted, scheduler, advance }) => {
    const now = await ewa('POST', '/accounts/acc-1/payments', { amount: '120', currency: 'PLN', creditorName: 'Landlord', creditorIban: CREDITOR, reference: 'rent' });
    assert.strictEqual(now.status, 201);
    assert.strictEqual(now.json.status, 'executed');
    assert.strictEqual(now.json.amount, '120.00');
    const later = await ewa('POST', '/accounts/acc-1/payments', { amount: '50.00', currency: 'PLN', creditorName: 'Gym', creditorIban: CREDITOR, executionDate: '2026-11-05' });
    assert.strictEqual(later.json.status, 'scheduled');
    assert.strictEqual((await jan('POST', '/accounts/acc-1/payments', { amount: '1', currency: 'PLN', creditorName: 'x', creditorIban: CREDITOR })).status, 403);
    advance(3 * 86400000);
    assert.deepStrictEqual(await scheduler.runDue(), { executed: 1, failed: 0 });
    assert.deepStrictEqual(await scheduler.runDue(), { executed: 0, failed: 0 });
    assert.strictEqual(submitted.length, 2);
    assert.strictEqual((await jan('GET', `/accounts/acc-1/payments/${later.json.id}`)).json.status, 'executed');
  });
});

test('validation names the first bad field, and keys are idempotent', async () => {
  await withApp(async ({ ewa, submitted }) => {
    const bad = await ewa('POST', '/accounts/acc-1/payments', { amount: '1e3', currency: 'EUR', creditorName: '' });
    assert.strictEqual(bad.status, 400);
    assert.strictEqual(bad.json.error.param, 'amount');
    const body = { amount: '10.00', currency: 'PLN', creditorName: 'Shop', creditorIban: CREDITOR };
    const first = await ewa('POST', '/accounts/acc-1/payments', body, { 'idempotency-key': 'k-1' });
    const again = await ewa('POST', '/accounts/acc-1/payments', body, { 'idempotency-key': 'k-1' });
    assert.deepStrictEqual(again.json, first.json);
    assert.strictEqual(submitted.length, 1);
    assert.strictEqual((await ewa('POST', '/accounts/acc-1/payments', { ...body, amount: '11.00' }, { 'idempotency-key': 'k-1' })).status, 409);
  });
});

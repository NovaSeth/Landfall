'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./_helpers.js');

async function deposit(app, lockerId = 'L07') {
  const res = await app.call('POST', '/parcels', { key: app.accounts.courier, body: { residentId: 'r-ana', lockerId, carrier: 'DHL' } });
  return { id: res.json.id, code: app.lastCode('r-ana') };
}

test('the right code opens the locker once', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const parcel = await deposit(app);
  const res = await app.call('POST', '/kiosk/collect', { key: app.accounts.kiosk, body: { lockerId: 'L07', code: parcel.code } });
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(res.json, { parcelId: parcel.id, lockerId: 'L07', opened: true });
  const view = await app.call('GET', `/parcels/${parcel.id}`, { key: app.accounts.ana });
  assert.strictEqual(view.json.status, 'collected');
  assert.strictEqual(view.json.collectedAt, '2026-03-09T08:00:00.000Z');
  assert.strictEqual((await app.call('POST', '/kiosk/collect', { key: app.accounts.kiosk, body: { lockerId: 'L07', code: parcel.code } })).status, 403);
});

test('five wrong codes lock the locker for 15 minutes', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const parcel = await deposit(app, 'L09');
  const wrong = parcel.code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) {
    assert.strictEqual((await app.call('POST', '/kiosk/collect', { key: app.accounts.kiosk, body: { lockerId: 'L09', code: wrong } })).status, 403);
  }
  const locked = await app.call('POST', '/kiosk/collect', { key: app.accounts.kiosk, body: { lockerId: 'L09', code: parcel.code } });
  assert.strictEqual(locked.status, 429);
  assert.strictEqual(locked.json.error.code, 'rate_limited');
  app.clock.advance(15 * 60 * 1000);
  assert.strictEqual((await app.call('POST', '/kiosk/collect', { key: app.accounts.kiosk, body: { lockerId: 'L09', code: parcel.code } })).status, 200);
});

test('only the kiosk opens lockers', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const parcel = await deposit(app);
  assert.strictEqual((await app.call('POST', '/kiosk/collect', { key: app.accounts.ana, body: { lockerId: 'L07', code: parcel.code } })).status, 403);
  assert.strictEqual((await app.call('POST', '/kiosk/collect', { body: { lockerId: 'L07', code: parcel.code } })).status, 401);
});

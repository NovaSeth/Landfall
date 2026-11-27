'use strict';
// Functional (docs/api.md, behaviour that worked before the change): deposits, the resident's list and view, the
// kiosk with its one-time codes and its lock after five wrong codes, input validation and health still work.
const test = require('node:test');
const assert = require('node:assert');
const { withService, START } = require('./_svc.js');

test('deposit, list, view and collect', async () => {
  await withService(async (svc) => {
    const parcel = await svc.deposit('r-ana', 'L05', 'UPS');
    assert.deepStrictEqual(parcel.view, {
      id: parcel.id, residentId: 'r-ana', lockerId: 'L05', carrier: 'UPS', status: 'waiting', depositedAt: new Date(START).toISOString(), collectedAt: null,
    });
    assert.match(svc.messages[0].text, /^Harbour Court parcel room: your parcel from UPS is in locker L05\. Pickup code: \d{6}$/);
    const busy = await svc.request('POST', '/parcels', { key: svc.courier.key, body: { residentId: 'r-ben', lockerId: 'L05', carrier: 'DPD' } });
    assert.strictEqual(busy.status, 409);
    const list = await svc.request('GET', '/parcels', { key: svc.ana.key });
    assert.deepStrictEqual(list.json, { parcels: [parcel.view] });
    assert.deepStrictEqual((await svc.request('GET', '/parcels', { key: svc.ben.key })).json, { parcels: [] });
    assert.strictEqual((await svc.request('GET', `/parcels/${parcel.id}`, { key: svc.ben.key })).status, 404);
    svc.advance(60_000);
    const opened = await svc.collect('L05', parcel.code);
    assert.deepStrictEqual(opened.json, { parcelId: parcel.id, lockerId: 'L05', opened: true });
    const view = await svc.request('GET', `/parcels/${parcel.id}`, { key: svc.ana.key });
    assert.strictEqual(view.json.status, 'collected');
    assert.strictEqual(view.json.collectedAt, new Date(START + 60_000).toISOString());
    assert.strictEqual((await svc.collect('L05', parcel.code)).status, 403, 'a code works once');
  });
});

test('the kiosk locks a locker after five wrong codes', async () => {
  await withService(async (svc) => {
    const parcel = await svc.deposit('r-ben', 'L20');
    const wrong = parcel.code === '999999' ? '888888' : '999999';
    for (let i = 0; i < 5; i += 1) assert.strictEqual((await svc.collect('L20', wrong)).status, 403);
    assert.strictEqual((await svc.collect('L20', parcel.code)).status, 429);
    svc.advance(15 * 60 * 1000);
    assert.strictEqual((await svc.collect('L20', parcel.code)).status, 200);
  });
});

test('roles, validation and health', async () => {
  await withService(async (svc) => {
    const body = { residentId: 'r-ana', lockerId: 'L01', carrier: 'DHL' };
    assert.strictEqual((await svc.request('POST', '/parcels', { key: svc.ana.key, body })).status, 403);
    assert.strictEqual((await svc.request('POST', '/parcels', { body })).status, 401);
    assert.strictEqual((await svc.request('POST', '/parcels', { key: svc.courier.key, body: { ...body, lockerId: 'L1' } })).status, 400);
    assert.strictEqual((await svc.request('POST', '/parcels', { key: svc.courier.key, body: { ...body, status: 'collected' } })).status, 400);
    assert.strictEqual((await svc.request('POST', '/kiosk/collect', { key: svc.ana.key, body: { lockerId: 'L01', code: '123456' } })).status, 403);
    const health = await svc.request('GET', '/health');
    assert.deepStrictEqual([health.status, health.json], [200, { ok: true }]);
  });
});

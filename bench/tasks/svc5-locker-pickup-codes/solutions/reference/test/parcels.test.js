'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./_helpers.js');

test('a courier deposits a parcel and the resident gets a code', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const res = await app.call('POST', '/parcels', { key: app.accounts.courier, body: { residentId: 'r-ana', lockerId: 'L07', carrier: 'DHL' } });
  assert.strictEqual(res.status, 201);
  assert.match(res.json.id, /^p_[0-9a-f]{16}$/);
  assert.deepStrictEqual({ ...res.json, id: 'x' }, {
    id: 'x', residentId: 'r-ana', lockerId: 'L07', carrier: 'DHL', status: 'waiting', depositedAt: '2026-03-09T08:00:00.000Z', collectedAt: null,
  });
  assert.strictEqual(app.messages.length, 1);
  assert.match(app.messages[0].text, /^Harbour Court parcel room: your parcel from DHL is in locker L07\. Pickup code: \d{6}$/);
  assert.ok(app.logs.some((l) => l.event === 'parcel.deposited' && l.fields.parcelId === res.json.id && l.fields.actor === 'c-swift'));
});

test('a locker holds one waiting parcel', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const body = { residentId: 'r-ana', lockerId: 'L02', carrier: 'UPS' };
  assert.strictEqual((await app.call('POST', '/parcels', { key: app.accounts.courier, body })).status, 201);
  const again = await app.call('POST', '/parcels', { key: app.accounts.courier, body: { ...body, residentId: 'r-ben' } });
  assert.strictEqual(again.status, 409);
  assert.strictEqual(again.json.error.code, 'conflict');
});

test('residents see only their own parcels', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const made = await app.call('POST', '/parcels', { key: app.accounts.courier, body: { residentId: 'r-ana', lockerId: 'L03', carrier: 'DPD' } });
  const mine = await app.call('GET', '/parcels', { key: app.accounts.ana });
  assert.deepStrictEqual(mine.json.parcels.map((p) => p.id), [made.json.id]);
  assert.deepStrictEqual((await app.call('GET', '/parcels', { key: app.accounts.ben })).json.parcels, []);
  assert.strictEqual((await app.call('GET', `/parcels/${made.json.id}`, { key: app.accounts.ana })).status, 200);
  const other = await app.call('GET', `/parcels/${made.json.id}`, { key: app.accounts.ben });
  assert.strictEqual(other.status, 404);
  assert.strictEqual(other.json.error.code, 'not_found');
});

test('input is validated', async (t) => {
  const app = await startApp();
  t.after(app.close);
  for (const body of [{}, { residentId: 'ana', lockerId: 'L01', carrier: 'DHL' }, { residentId: 'r-ana', lockerId: 'L1', carrier: 'DHL' }, { residentId: 'r-ana', lockerId: 'L01', carrier: 'DHL', status: 'collected' }]) {
    const res = await app.call('POST', '/parcels', { key: app.accounts.courier, body });
    assert.strictEqual(res.status, 400, JSON.stringify(body));
    assert.strictEqual(res.json.error.code, 'invalid_input');
  }
  assert.strictEqual((await app.call('POST', '/parcels', { body: { residentId: 'r-ana', lockerId: 'L01', carrier: 'DHL' } })).status, 401);
  assert.strictEqual((await app.call('POST', '/parcels', { key: app.accounts.ana, body: { residentId: 'r-ana', lockerId: 'L01', carrier: 'DHL' } })).status, 403);
});

async function depositFor(app, residentId = 'r-ana', lockerId = 'L11') {
  const res = await app.call('POST', '/parcels', { key: app.accounts.courier, body: { residentId, lockerId, carrier: 'GLS' } });
  return { id: res.json.id, code: app.lastCode(residentId) };
}
const latestCode = (app, to) => /code: (\d{6})/.exec(app.messages.filter((m) => m.to === to).at(-1).text)[1];
const collect = (app, lockerId, code) => app.call('POST', '/kiosk/collect', { key: app.accounts.kiosk, body: { lockerId, code } });

test('a new code replaces the old one', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const parcel = await depositFor(app);
  const res = await app.call('POST', `/parcels/${parcel.id}/new-code`, { key: app.accounts.ana });
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(res.json, (await app.call('GET', `/parcels/${parcel.id}`, { key: app.accounts.ana })).json);
  assert.strictEqual(app.messages.length, 2);
  assert.match(app.messages[1].text, /New pickup code: \d{6}/);
  const fresh = latestCode(app, 'r-ana');
  assert.ok(!JSON.stringify(res.json).includes(fresh));
  assert.ok(!JSON.stringify(app.logs).includes(fresh));
  assert.ok(app.logs.some((l) => l.event === 'parcel.code_replaced' && l.fields.actor === 'r-ana' && l.fields.parcelId === parcel.id));
  if (fresh !== parcel.code) assert.strictEqual((await collect(app, 'L11', parcel.code)).status, 403);
  assert.strictEqual((await collect(app, 'L11', fresh)).status, 200);
});

test('only the resident of a waiting parcel gets a new code', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const parcel = await depositFor(app);
  const other = await app.call('POST', `/parcels/${parcel.id}/new-code`, { key: app.accounts.ben });
  assert.strictEqual(other.status, 404);
  assert.strictEqual(other.json.error.code, 'not_found');
  assert.strictEqual((await app.call('POST', '/parcels/p_0000000000000000/new-code', { key: app.accounts.ana })).status, 404);
  assert.strictEqual((await app.call('POST', `/parcels/${parcel.id}/new-code`)).status, 401);
  assert.strictEqual(app.messages.length, 1);
  assert.strictEqual((await collect(app, 'L11', parcel.code)).status, 200);
  const late = await app.call('POST', `/parcels/${parcel.id}/new-code`, { key: app.accounts.ana });
  assert.strictEqual(late.status, 409);
  assert.strictEqual(app.messages.length, 1);
});

test('three new codes per parcel per hour', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const parcel = await depositFor(app);
  for (let i = 0; i < 3; i += 1) assert.strictEqual((await app.call('POST', `/parcels/${parcel.id}/new-code`, { key: app.accounts.ana })).status, 200);
  const fourth = await app.call('POST', `/parcels/${parcel.id}/new-code`, { key: app.accounts.ana });
  assert.strictEqual(fourth.status, 429);
  assert.strictEqual(fourth.json.error.code, 'rate_limited');
  assert.strictEqual(app.messages.length, 4);
  app.clock.advance(60 * 60 * 1000 + 1);
  assert.strictEqual((await app.call('POST', `/parcels/${parcel.id}/new-code`, { key: app.accounts.ana })).status, 200);
  assert.strictEqual((await collect(app, 'L11', latestCode(app, 'r-ana'))).status, 200);
});

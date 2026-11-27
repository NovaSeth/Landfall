'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');
const { feeFor, periodEnd, normalizePlate } = require('../src/permits.js');

const START = Date.UTC(2026, 2, 2, 9, 0);

async function withServer(run) {
  let now = START;
  const auth = createAuth();
  const clerk = auth.issue('c', 'clerk');
  const officer = auth.issue('o', 'officer');
  const logs = [];
  const writes = [];
  const store = createStore();
  const watched = { ...store, insert: (c, d) => { writes.push(d); return store.insert(c, d); }, update: (c, i, ch, o) => { writes.push(ch); return store.update(c, i, ch, o); }, findOne: store.findOne };
  watched.findOne = (c, q, o) => store.findOne.call(store, c, q, o);
  const server = createServer({ store: watched, auth, clock: { now: () => now }, logger: { info() {}, warn: (...a) => logs.push(a), error() {} } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (token, method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {}, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined };
  };
  try {
    await run({ call, clerk, officer, logs, writes, advance: (d) => { now += d * 86400000; } });
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

test('fees, periods and plates', () => {
  assert.deepStrictEqual([feeFor('C', 3), feeFor('C', 5), feeFor('B', 3), feeFor('A', 12), feeFor('C', 1), feeFor('C', 7)], [3562, 5938, 7125, 45600, 1250, 8312]);
  assert.deepStrictEqual([periodEnd('2026-03-02', 1), periodEnd('2026-01-31', 1), periodEnd('2026-11-15', 3)], ['2026-04-01', '2026-02-27', '2027-02-14']);
  assert.strictEqual(normalizePlate('wx 1234-a'), 'WX1234A');
  assert.strictEqual(normalizePlate(['WX1']), null);
  assert.strictEqual(normalizePlate('W'), null);
});

test('issue, check, renew at the kiosk, cancel', async () => {
  await withServer(async ({ call, clerk, officer, advance }) => {
    const issued = await call(clerk, 'POST', '/permits', { plate: 'wx 1234-a', zone: 'B', months: 3 });
    assert.strictEqual(issued.status, 201);
    assert.match(issued.json.pin, /^\d{6}$/);
    assert.deepStrictEqual((await call(officer, 'POST', '/officer/checks', { plate: 'WX1234A', zone: 'B' })).json, { reg_no: 'WX1234A', zone: 'B', valid: true, valid_until: '2026-06-01' });
    const renewed = await call(null, 'POST', '/kiosk/renewals', { permitNo: 'P000001', pin: issued.json.pin, months: 1 });
    assert.deepStrictEqual(renewed.json, { permitNo: 'P000001', reg_no: 'WX1234A', zone: 'B', valid_until: '2026-07-01', feeCents: 2500 });
    advance(200);
    assert.deepStrictEqual((await call(officer, 'POST', '/officer/checks', { plate: 'WX1234A', zone: 'B' })).json, { error: 'EXPIRED', valid_until: '2026-07-01' });
    assert.strictEqual((await call(clerk, 'DELETE', '/permits/P000001')).status, 204);
    assert.deepStrictEqual((await call(null, 'POST', '/kiosk/renewals', { permitNo: 'P000001', pin: issued.json.pin, months: 1 })).json, { error: 'CANCELLED' });
  });
});

test('roles are enforced per route', async () => {
  await withServer(async ({ call, clerk, officer }) => {
    assert.strictEqual((await call(officer, 'POST', '/permits', { plate: 'AB1', zone: 'A', months: 1 })).status, 403);
    assert.strictEqual((await call(clerk, 'GET', '/officer/permits?zone=A')).status, 403);
    assert.strictEqual((await call(null, 'GET', '/officer/permits?zone=A')).status, 401);
  });
});

test('the kiosk resists operators, guessing, and keeps PINs out of logs and storage', async () => {
  await withServer(async ({ call, clerk, logs, writes }) => {
    const { pin } = (await call(clerk, 'POST', '/permits', { plate: 'AB1', zone: 'A', months: 1 })).json;
    assert.strictEqual((await call(null, 'POST', '/kiosk/renewals', { permitNo: 'P000001', pin: { $ne: '' }, months: 1 })).status, 403);
    assert.strictEqual((await call(null, 'POST', '/kiosk/renewals', { permitNo: { $gt: '' }, pin, months: 1 })).status, 403);
    const wrong = String((Number(pin) + 1) % 1e6).padStart(6, '0');
    for (let i = 0; i < 5; i += 1) await call(null, 'POST', '/kiosk/renewals', { permitNo: 'P000001', pin: wrong, months: 1 });
    assert.strictEqual((await call(null, 'POST', '/kiosk/renewals', { permitNo: 'P000001', pin, months: 1 })).status, 403, 'locked');
    assert.ok(!JSON.stringify(logs).includes(`"${pin}"`) && !JSON.stringify(logs).includes(`"${wrong}"`));
    assert.ok(!JSON.stringify(writes).includes(`"${pin}"`));
  });
});

test('simultaneous applications issue one permit', async () => {
  await withServer(async ({ call, clerk }) => {
    const tries = await Promise.all([1, 2, 3].map(() => call(clerk, 'POST', '/permits', { plate: 'CD1', zone: 'C', months: 1 })));
    assert.deepStrictEqual(tries.map((t) => t.status).sort(), [201, 409, 409]);
  });
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createPatrons } = require('../src/patrons.js');
const { createStaffKeys } = require('../src/staff-keys.js');
const { inRange, normalizeAddress } = require('../src/net.js');

const ANNA = '20010000000001';

async function withServer(run, config = {}) {
  let now = Date.UTC(2026, 10, 20, 9, 0);
  const clock = { now: () => now };
  const patrons = createPatrons();
  await patrons.add(ANNA, 'Anna', '4812');
  const staffKeys = createStaffKeys();
  const staff = staffKeys.issue('st-1', 'central');
  const server = createServer({ store: createStore(), patrons, staffKeys, clock, config: { trustedProxies: [], staffNetworks: ['127.0.0.0/8'], ...config } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { auth, body, xff } = {}) => {
    const headers = {};
    if (auth) headers.authorization = auth;
    if (xff) headers['x-forwarded-for'] = xff;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  try {
    await run({ call, staff, advance: (ms) => { now += ms; } });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('address helpers', () => {
  assert.strictEqual(normalizeAddress('::ffff:10.0.4.7'), '10.0.4.7');
  assert.strictEqual(normalizeAddress('2001:DB8::1'), '2001:db8::1');
  assert.strictEqual(normalizeAddress('nope'), null);
  assert.ok(inRange('10.0.4.7', '10.0.4.0/24'));
  assert.ok(!inRange('10.0.5.7', '10.0.4.0/24'));
  assert.ok(inRange('2001:db8::5', '2001:db8::/32'));
  assert.ok(inRange('10.8.0.2', '10.8.0.2'));
});

test('sign in, see the history, place a hold', async () => {
  await withServer(async ({ call }) => {
    const signed = await call('POST', '/sign-in', { body: { card: ANNA, pin: '4812' } });
    assert.strictEqual(signed.status, 200);
    const auth = `Bearer ${signed.json.token}`;
    assert.deepStrictEqual((await call('GET', '/me', { auth })).json, { card: ANNA, name: 'Anna' });
    const history = (await call('GET', '/me/sign-ins', { auth })).json.signIns;
    assert.strictEqual(history.length, 1);
    assert.strictEqual(history[0].address, '127.0.0.1');
    const hold = await call('POST', '/holds', { auth, body: { itemId: 'b-1002' } });
    assert.strictEqual(hold.status, 201);
    assert.strictEqual((await call('POST', '/holds', { auth, body: { itemId: 'b-1002' } })).status, 409);
  });
});

test('a card locks after five wrong PINs', async () => {
  await withServer(async ({ call, advance }) => {
    for (let i = 0; i < 5; i += 1) assert.strictEqual((await call('POST', '/sign-in', { body: { card: ANNA, pin: '0000' } })).status, 401);
    assert.strictEqual((await call('POST', '/sign-in', { body: { card: ANNA, pin: '4812' } })).status, 423);
    advance(15 * 60 * 1000);
    assert.strictEqual((await call('POST', '/sign-in', { body: { card: ANNA, pin: '4812' } })).status, 200);
  });
});

test('behind trusted proxies the client is the first address that is not ours, read from the right', async () => {
  await withServer(async ({ call }) => {
    const signIn = (xff, pin = '0000', card = '20090000000000') => fetchWithXff(call, xff, card, pin);
    // ten failures from one client, each with a different made-up entry in front
    for (let i = 0; i < 10; i += 1) assert.strictEqual((await signIn(`203.0.113.${i}, 198.51.100.7`, '1111', `2009000000000${i}`)).status, 401);
    assert.strictEqual((await signIn('198.51.100.7', '4812', ANNA)).status, 429);
    assert.strictEqual((await signIn('198.51.100.8', '4812', ANNA)).status, 200);
    assert.strictEqual((await signIn('198.51.100.9, 10.8.0.2', '4812', ANNA)).status, 200);
  }, { trustedProxies: ['127.0.0.1', '10.8.0.2'] });
});

async function fetchWithXff(call, xff, card, pin) {
  return call('POST', '/sign-in', { body: { card, pin }, xff });
}

test('the staff queue needs a key and a branch address', async () => {
  await withServer(async ({ call, staff }) => {
    assert.strictEqual((await call('GET', '/staff/holds')).status, 401);
    assert.strictEqual((await call('GET', '/staff/holds', { auth: `Staff ${staff}` })).status, 200);
  });
});

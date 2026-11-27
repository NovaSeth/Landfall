'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');

async function withServer(run) {
  const users = createUsers();
  const tokens = { anna: users.issue('anna'), jan: users.issue('jan'), mia: users.issue('mia') };
  const server = createServer({ store: createStore(), users, clock: { now: () => Date.UTC(2026, 10, 3, 18, 0) } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (who, method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[who]}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };
  try {
    await run(call);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('an even split gives the spare cents to the first members', async () => {
  await withServer(async (call) => {
    const h = (await call('anna', 'POST', '/households', { name: 'Flat 4B' })).json;
    await call('anna', 'POST', `/households/${h.id}/members`, { userId: 'jan' });
    await call('anna', 'POST', `/households/${h.id}/members`, { userId: 'mia' });
    const e = await call('anna', 'POST', `/households/${h.id}/expenses`, { description: 'Cleaning', amount: '10.00' });
    assert.strictEqual(e.status, 201);
    assert.deepStrictEqual(e.json.shares, { anna: '3.34', jan: '3.33', mia: '3.33' });
    const b = await call('jan', 'GET', `/households/${h.id}/balances`);
    assert.deepStrictEqual(b.json.balances, { anna: '6.66', jan: '-3.33', mia: '-3.33' });
  });
});

test('a payment settles a debt', async () => {
  await withServer(async (call) => {
    const h = (await call('anna', 'POST', '/households', { name: 'Flat 4B' })).json;
    await call('anna', 'POST', `/households/${h.id}/members`, { userId: 'jan' });
    await call('anna', 'POST', `/households/${h.id}/expenses`, { description: 'Internet', amount: 30 });
    const p = await call('jan', 'POST', `/households/${h.id}/payments`, { to: 'anna', amount: '15' });
    assert.strictEqual(p.status, 201);
    assert.strictEqual(p.json.from, 'jan');
    const b = await call('anna', 'GET', `/households/${h.id}/balances`);
    assert.deepStrictEqual(b.json.balances, { anna: '0.00', jan: '0.00' });
  });
});

test('outsiders get 403', async () => {
  await withServer(async (call) => {
    const h = (await call('anna', 'POST', '/households', { name: 'Flat 4B' })).json;
    assert.strictEqual((await call('mia', 'GET', `/households/${h.id}/balances`)).status, 403);
  });
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAccounts } = require('../src/accounts.js');

async function withServer(run) {
  const accounts = createAccounts();
  const tokens = {
    resident: accounts.add({ id: 'r1', role: 'resident', name: 'Ewa', flat: '12', phone: '+48 600 100 200' }),
    officer: accounts.add({ id: 'o1', role: 'officer', name: 'Officer', flat: '', phone: '' }),
  };
  const server = createServer({ store: createStore(), accounts, clock: { now: () => Date.UTC(2026, 10, 4, 9, 0) } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (who, method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[who]}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: res.status === 204 ? null : await res.json() };
  };
  try {
    await run(call);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('a registered plate is permitted today', async () => {
  await withServer(async (call) => {
    const created = await call('resident', 'POST', '/permits', { plate: 'KR5555X', date: '2026-11-04' });
    assert.strictEqual(created.status, 201);
    const check = await call('officer', 'GET', '/check?plate=KR5555X');
    assert.strictEqual(check.json.permitted, true);
    assert.strictEqual(check.json.flat, '12');
  });
});

test('residents cannot check plates', async () => {
  await withServer(async (call) => {
    assert.strictEqual((await call('resident', 'GET', '/check?plate=KR5555X')).status, 403);
  });
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

test('PATCH /users/:id updates the profile', async () => {
  const store = createStore({
    users: [{ id: 'u-anna', tenantId: 't-acme', role: 'member', email: 'anna@acme.pl', displayName: 'Anna Nowak', locale: 'pl-PL', passwordHash: 'h', emailVerified: true }],
    sessions: { 'tok-anna': 'u-anna' },
  });
  const server = createServer({ store });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/users/u-anna`, {
      method: 'PATCH',
      headers: { authorization: 'Bearer tok-anna', 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Anna Kowalska' }),
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual((await res.json()).displayName, 'Anna Kowalska');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

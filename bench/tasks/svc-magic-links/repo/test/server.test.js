'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

async function withServer(run) {
  const store = createStore();
  const mails = [];
  const lines = [];
  const server = createServer({
    store,
    mailer: { send: async (message) => { mails.push(message); } },
    clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) },
    logger: { info: (m) => lines.push(m), warn: (m) => lines.push(m), error: (m) => lines.push(m) },
    config: { appUrl: 'https://app.example.pl' },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`, { store, mails, lines });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('health', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/health`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { ok: true });
  });
});

test('unknown routes answer 404 as JSON', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/nope`);
    assert.strictEqual(res.status, 404);
    assert.deepStrictEqual(await res.json(), { error: 'not found' });
  });
});

test('the store keeps accounts and finds them by id and address', () => {
  const store = createStore();
  const anna = store.addAccount({ email: 'anna.kowalska@example.pl', name: 'Anna Kowalska' });
  assert.deepStrictEqual(anna, { id: 1, email: 'anna.kowalska@example.pl', name: 'Anna Kowalska' });
  assert.deepStrictEqual(store.getAccount(1), anna);
  assert.deepStrictEqual(store.findAccountByEmail('anna.kowalska@example.pl'), anna);
  assert.strictEqual(store.findAccountByEmail('nobody@example.pl'), null);
  assert.deepStrictEqual(store.updateAccount(1, { email: 'anna@example.pl' }).email, 'anna@example.pl');
  assert.strictEqual(store.findAccountByEmail('anna.kowalska@example.pl'), null);
  assert.strictEqual(store.getAccount(2), null);
});

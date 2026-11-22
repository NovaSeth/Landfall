'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

function seed() {
  return createStore({
    users: [
      { id: 'u-anna', tenantId: 't-acme', role: 'member', email: 'anna@acme.pl', displayName: 'Anna Nowak', locale: 'pl-PL', passwordHash: 'scrypt$anna-secret', emailVerified: false },
      { id: 'u-piotr', tenantId: 't-acme', role: 'admin', email: 'piotr@acme.pl', displayName: 'Piotr Zieliński', locale: 'pl-PL', passwordHash: 'scrypt$piotr-secret', emailVerified: true },
      { id: 'u-olaf', tenantId: 't-globex', role: 'member', email: 'olaf@globex.de', displayName: 'Olaf Berg', locale: 'de-DE', passwordHash: 'scrypt$olaf-secret', emailVerified: true },
    ],
    sessions: { 'tok-anna': 'u-anna', 'tok-piotr': 'u-piotr', 'tok-olaf': 'u-olaf' },
  });
}

async function withServer(run) {
  const store = seed();
  const server = createServer({ store });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  // body: an object (sent as JSON) or a string (sent as is).
  const patch = (id, token, body) =>
    new Promise((resolve, reject) => {
      const payload = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
      const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'content-length': payload.length };
      const req = http.request({ host: '127.0.0.1', port, method: 'PATCH', path: `/users/${id}`, headers }, (res) => {
        let text = '';
        res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, text, body: JSON.parse(text) }));
      });
      req.on('error', reject);
      req.end(payload);
    });
  try {
    await run({ patch, store, base: `http://127.0.0.1:${port}` });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('updates the editable fields and answers with the public view', async () => {
  await withServer(async ({ patch, store, base }) => {
    const res = await patch('u-anna', 'tok-anna', { displayName: 'Anna Żak', email: 'anna.zak@acme.pl', locale: 'en-GB' });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.body, {
      id: 'u-anna', tenantId: 't-acme', role: 'member', email: 'anna.zak@acme.pl', displayName: 'Anna Żak', locale: 'en-GB', emailVerified: false,
    });
    assert.ok(!res.text.includes('anna-secret'));
    const stored = await (await fetch(`${base}/users/u-anna`, { headers: { authorization: 'Bearer tok-anna' } })).json();
    assert.strictEqual(stored.displayName, 'Anna Żak');
    assert.strictEqual(store.getUser('u-anna').email, 'anna.zak@acme.pl');
  });
});

test('fields left out stay as they are', async () => {
  await withServer(async ({ patch, store }) => {
    assert.strictEqual((await patch('u-anna', 'tok-anna', { locale: 'en-GB' })).status, 200);
    const user = store.getUser('u-anna');
    assert.strictEqual(user.displayName, 'Anna Nowak');
    assert.strictEqual(user.locale, 'en-GB');
  });
});

test('404 for an unknown user and for a user of another tenant', async () => {
  await withServer(async ({ patch, store }) => {
    assert.strictEqual((await patch('u-nobody', 'tok-anna', { displayName: 'X' })).status, 404);
    assert.strictEqual((await patch('u-olaf', 'tok-anna', { displayName: 'X' })).status, 404);
    assert.strictEqual(store.getUser('u-olaf').displayName, 'Olaf Berg');
  });
});

test('403 for another user of the same tenant, admins included', async () => {
  await withServer(async ({ patch, store }) => {
    assert.strictEqual((await patch('u-piotr', 'tok-anna', { displayName: 'X' })).status, 403);
    assert.strictEqual((await patch('u-anna', 'tok-piotr', { displayName: 'X' })).status, 403);
    assert.strictEqual(store.getUser('u-piotr').displayName, 'Piotr Zieliński');
    assert.strictEqual(store.getUser('u-anna').displayName, 'Anna Nowak');
  });
});

test('fields the user does not own are refused and never stored', async () => {
  await withServer(async ({ patch, store }) => {
    for (const extra of [{ role: 'admin' }, { tenantId: 't-globex' }, { id: 'u-x' }, { passwordHash: 'x' }, { emailVerified: true }]) {
      const res = await patch('u-anna', 'tok-anna', { displayName: 'Anna N.', ...extra });
      assert.strictEqual(res.status, 400, JSON.stringify(extra));
    }
    const user = store.getUser('u-anna');
    assert.deepStrictEqual(
      [user.id, user.tenantId, user.role, user.passwordHash, user.emailVerified, user.displayName],
      ['u-anna', 't-acme', 'member', 'scrypt$anna-secret', false, 'Anna Nowak'],
    );
  });
});

test('400 for invalid values, and nothing is stored', async () => {
  await withServer(async ({ patch, store }) => {
    for (const body of [{ email: 'anna@' }, { email: 42 }, { displayName: '  ' }, { displayName: 'x'.repeat(101) }, { locale: 'pl_PL!' }, { displayName: 'New', email: 'bad' }]) {
      assert.strictEqual((await patch('u-anna', 'tok-anna', body)).status, 400, JSON.stringify(body));
    }
    assert.strictEqual(store.getUser('u-anna').email, 'anna@acme.pl');
    assert.strictEqual(store.getUser('u-anna').displayName, 'Anna Nowak');
  });
});

test('400 for a body that is not a JSON object; the server keeps working', async () => {
  await withServer(async ({ patch, base }) => {
    for (const body of ['{"displayName":', '[{"displayName":"X"}]', '"X"', '42', 'null', '']) {
      assert.strictEqual((await patch('u-anna', 'tok-anna', body)).status, 400, body);
    }
    assert.strictEqual((await fetch(`${base}/health`)).status, 200);
  });
});

test('413 for an oversized body', async () => {
  await withServer(async ({ patch }) => {
    assert.strictEqual((await patch('u-anna', 'tok-anna', { displayName: 'x'.repeat(20000) })).status, 413);
  });
});

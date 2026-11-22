'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createPasswords } = require('../src/passwords.js');

async function withServer(run) {
  const server = createServer({
    store: createStore(),
    clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) },
    passwords: createPasswords({ N: 1024 }),
    mailer: { send() {} },
    config: { publicUrl: 'https://notes.example' },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('health answers without authentication', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/health`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { ok: true });
  });
});

test('unknown routes answer 404', async () => {
  await withServer(async (base) => {
    assert.strictEqual((await fetch(`${base}/nope`)).status, 404);
  });
});

test('the store hands out copies', () => {
  const store = createStore();
  const note = store.insert('notes', { title: 'Plan' });
  note.title = 'changed';
  assert.strictEqual(store.get('notes', note.id).title, 'Plan');
  assert.strictEqual(store.update('notes', note.id, { title: 'Plan B' }).title, 'Plan B');
  assert.deepStrictEqual(store.find('notes', (n) => n.title === 'Plan B').map((n) => n.id), [note.id]);
  assert.strictEqual(store.remove('notes', note.id), true);
  assert.strictEqual(store.get('notes', note.id), null);
});

test('passwords verify against their hash only', async () => {
  const passwords = createPasswords({ N: 1024 });
  const hash = await passwords.hash('Wiosna-2026!');
  assert.notStrictEqual(hash, 'Wiosna-2026!');
  assert.strictEqual(await passwords.verify('Wiosna-2026!', hash), true);
  assert.strictEqual(await passwords.verify('wiosna-2026!', hash), false);
  assert.strictEqual(await passwords.verify('Wiosna-2026!', 'garbage'), false);
});

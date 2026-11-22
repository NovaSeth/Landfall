'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../src/server.js');
const { createMemoryStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');

async function withServer(run) {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'file-drop-'));
  const users = createUsers([{ id: 'anna', name: 'Anna Kowalska', apiKey: 'anna-key-0123456789abcdef' }]);
  const clock = { now: () => Date.UTC(2026, 10, 2, 9, 30) };
  const server = createServer({ storageDir, store: createMemoryStore(), clock, users });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(storageDir, { recursive: true, force: true });
  }
}

test('health answers without a key', async () => {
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

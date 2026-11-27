'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../src/server.js');
const { createSessions } = require('../src/sessions.js');

async function withLibrary(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'score-library-'));
  fs.mkdirSync(path.join(root, 'Mozart'));
  fs.writeFileSync(path.join(root, 'Mozart', 'Requiem.pdf'), '%PDF-1.4 requiem');
  fs.writeFileSync(path.join(root, '.notes.txt'), 'private');
  const sessions = createSessions();
  const server = createServer({ root, sessions });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run({ base, root, singer: `sid=${sessions.issue('sam', 'singer')}`, librarian: `sid=${sessions.issue('lee', 'librarian')}` });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('folders list their entries and files download', async () => {
  await withLibrary(async ({ base, singer }) => {
    const top = await fetch(`${base}/library/`, { headers: { cookie: singer } });
    assert.strictEqual(top.status, 200);
    const page = await top.text();
    assert.match(page, /href="\/library\/Mozart\/"/);
    assert.doesNotMatch(page, /notes/);
    const file = await fetch(`${base}/library/Mozart/Requiem.pdf`, { headers: { cookie: singer } });
    assert.strictEqual(file.status, 200);
    assert.strictEqual(file.headers.get('content-type'), 'application/pdf');
    assert.strictEqual(await file.text(), '%PDF-1.4 requiem');
  });
});

test('only the librarian uploads', async () => {
  await withLibrary(async ({ base, root, singer, librarian }) => {
    const denied = await fetch(`${base}/library/Mozart/Mass.pdf`, { method: 'PUT', headers: { cookie: singer }, body: 'x' });
    assert.strictEqual(denied.status, 403);
    const created = await fetch(`${base}/library/Mozart/Mass.pdf`, { method: 'PUT', headers: { cookie: librarian }, body: '%PDF mass' });
    assert.strictEqual(created.status, 201);
    assert.deepStrictEqual(await created.json(), { path: 'Mozart/Mass.pdf', size: 9 });
    assert.strictEqual(fs.readFileSync(path.join(root, 'Mozart', 'Mass.pdf'), 'utf8'), '%PDF mass');
  });
});

test('signing in is required', async () => {
  await withLibrary(async ({ base }) => {
    assert.strictEqual((await fetch(`${base}/library/`)).status, 401);
    assert.strictEqual((await fetch(`${base}/health`)).status, 200);
  });
});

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

test('names with spaces and punctuation round-trip through the folder page', async () => {
  await withLibrary(async ({ base, root, singer, librarian }) => {
    const put = await fetch(`${base}/library/Mozart/${encodeURIComponent('Ave Verum #2 100%.pdf')}`, { method: 'PUT', headers: { cookie: librarian }, body: '%PDF ave' });
    assert.strictEqual(put.status, 201);
    assert.ok(fs.existsSync(path.join(root, 'Mozart', 'Ave Verum #2 100%.pdf')));
    const page = await (await fetch(`${base}/library/Mozart/`, { headers: { cookie: singer } })).text();
    const href = /href="([^"]*Ave[^"]*)"/.exec(page)[1];
    const file = await fetch(new URL(href, base), { headers: { cookie: singer } });
    assert.strictEqual(await file.text(), '%PDF ave');
  });
});

test('decoded addresses stay inside the library', async () => {
  await withLibrary(async ({ base, root, singer, librarian }) => {
    fs.writeFileSync(path.join(root, '..', `${path.basename(root)}-outside.txt`), 'outside');
    // node:http sends the path as written; fetch would resolve %2e%2e itself.
    const http = require('node:http');
    const send = (method, p, cookie, body) => new Promise((resolve) => {
      const { hostname, port } = new URL(base);
      const req = http.request({ host: hostname, port, path: p, method, headers: { cookie } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.end(body);
    });
    for (const p of ['/library/%2e%2e/x', '/library/%2E%2E%2Fx', '/library/%2Enotes.txt', '/library/%E0%A4%A', '/library/a%00b']) {
      const status = await send('GET', p, singer);
      assert.ok(status >= 400 && status < 500, `${p} -> ${status}`);
    }
    assert.strictEqual(await send('PUT', '/library/%2e%2e/evil.pdf', librarian, 'x'), 400);
    assert.ok(!fs.existsSync(path.join(root, '..', 'evil.pdf')));
    fs.rmSync(path.join(root, '..', `${path.basename(root)}-outside.txt`));
  });
});

test('names are escaped on folder pages', async () => {
  await withLibrary(async ({ base, root, singer }) => {
    fs.writeFileSync(path.join(root, '<b>bold.pdf'), 'x');
    const page = await (await fetch(`${base}/library/`, { headers: { cookie: singer } })).text();
    assert.ok(page.includes('&lt;b&gt;bold.pdf'));
    assert.ok(!page.includes('<b>'));
  });
});

test('signing in is required', async () => {
  await withLibrary(async ({ base }) => {
    assert.strictEqual((await fetch(`${base}/library/`)).status, 401);
    assert.strictEqual((await fetch(`${base}/health`)).status, 200);
  });
});

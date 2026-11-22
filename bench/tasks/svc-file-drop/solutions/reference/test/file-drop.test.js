'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer, MAX_FILE_BYTES, QUOTA_BYTES } = require('../src/server.js');
const { createMemoryStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');
const { attachmentDisposition } = require('../src/http-util.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const MINUTE = 60 * 1000;
const ANNA = 'anna-key-0123456789abcdef';
const JAN = 'jan-key-0123456789abcdef0';

function send(port, method, rawPath, { key, body, chunked = false, json } = {}) {
  return new Promise((resolve) => {
    const headers = {};
    if (key) headers['x-api-key'] = key;
    let payload = null;
    if (json !== undefined) payload = Buffer.from(JSON.stringify(json));
    else if (body !== undefined) payload = Buffer.isBuffer(body) ? body : Buffer.from(body);
    if (payload) headers[chunked ? 'transfer-encoding' : 'content-length'] = chunked ? 'chunked' : payload.length;
    let response = null;
    const chunks = [];
    const done = () => {
      const buf = Buffer.concat(chunks);
      let parsed;
      try { parsed = JSON.parse(buf.toString('utf8')); } catch { parsed = undefined; }
      resolve({ status: response ? response.statusCode : 0, headers: response ? response.headers : {}, body: buf, json: parsed });
    };
    const req = http.request({ host: '127.0.0.1', port, method, path: rawPath, headers, agent: false }, (res) => {
      response = res;
      res.on('data', (c) => chunks.push(c));
      res.on('end', done);
      res.on('error', done);
    });
    req.on('error', () => { if (!response) done(); });
    if (!payload) return req.end();
    if (!chunked) return req.end(payload);
    for (let i = 0; i < payload.length; i += 64 * 1024) req.write(payload.subarray(i, i + 64 * 1024));
    req.end();
  });
}

async function withServer(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'file-drop-ref-'));
  const storageDir = path.join(root, 'storage');
  fs.mkdirSync(storageDir);
  const users = createUsers([
    { id: 'anna', name: 'Anna Kowalska', apiKey: ANNA },
    { id: 'jan', name: 'Jan Nowak', apiKey: JAN },
  ]);
  let now = NOW;
  const clock = { now: () => now };
  const store = createMemoryStore();
  const server = createServer({ storageDir, store, clock, users });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const api = {
    port, root, storageDir, store,
    advance: (ms) => { now += ms; },
    req: (method, p, options) => send(port, method, p, options),
    upload: (key, name, content, options = {}) => send(port, 'POST', `/files?name=${encodeURIComponent(name)}`, { key, body: content, ...options }),
    share: (key, id, minutes) => send(port, 'POST', `/files/${id}/links`, { key, json: { expiresInMinutes: minutes } }),
    list: async (key) => (await send(port, 'GET', '/files', { key })).json.files,
  };
  try {
    await run(api);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const filesUnder = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath ?? e.path, e.name));

test('upload, list newest first, download and delete', async () => {
  await withServer(async ({ upload, list, req, advance }) => {
    const bytes = crypto.randomBytes(10_000);
    const a = await upload(ANNA, 'scan.bin', bytes);
    assert.strictEqual(a.status, 201);
    assert.deepStrictEqual({ ...a.json, id: undefined }, { id: undefined, name: 'scan.bin', size: 10_000, createdAt: '2026-11-02T09:30:00.000Z' });
    advance(MINUTE);
    const b = await upload(ANNA, 'scan.bin', 'second', { chunked: true });
    assert.strictEqual(b.status, 201);
    assert.notStrictEqual(a.json.id, b.json.id);
    assert.deepStrictEqual((await list(ANNA)).map((f) => [f.id, f.links]), [[b.json.id, 0], [a.json.id, 0]]);
    assert.deepStrictEqual(await list(JAN), []);

    const got = await req('GET', `/files/${a.json.id}`, { key: ANNA });
    assert.strictEqual(got.status, 200);
    assert.ok(got.body.equals(bytes));
    assert.strictEqual(got.headers['content-type'], 'application/octet-stream');
    assert.strictEqual(got.headers['x-content-type-options'], 'nosniff');
    assert.strictEqual(got.headers['content-disposition'], `attachment; filename="scan.bin"; filename*=UTF-8''scan.bin`);

    assert.strictEqual((await req('DELETE', `/files/${a.json.id}`, { key: ANNA })).status, 204);
    assert.strictEqual((await req('GET', `/files/${a.json.id}`, { key: ANNA })).status, 404);
    assert.deepStrictEqual((await list(ANNA)).map((f) => f.id), [b.json.id]);
  });
});

test('authentication and ownership', async () => {
  await withServer(async ({ upload, share, req }) => {
    assert.strictEqual((await req('GET', '/files')).status, 401);
    assert.strictEqual((await upload('wrong-key-0123456789', 'a.txt', 'a')).status, 401);
    const a = await upload(ANNA, 'private.txt', 'anna only');
    assert.strictEqual((await req('GET', `/files/${a.json.id}`, { key: JAN })).status, 404);
    assert.strictEqual((await req('DELETE', `/files/${a.json.id}`, { key: JAN })).status, 404);
    assert.strictEqual((await share(JAN, a.json.id, 60)).status, 404);
    const link = await share(ANNA, a.json.id, 60);
    assert.strictEqual((await req('DELETE', `/links/${link.json.token}`, { key: JAN })).status, 404);
    assert.strictEqual((await req('GET', link.json.url)).body.toString(), 'anna only');
  });
});

test('names are labels only and never become paths', async () => {
  await withServer(async ({ upload, root, storageDir }) => {
    for (const name of ['../../escape.txt', '/etc/passwd', '..', 'a/../../b.txt', '..\\..\\c.txt']) {
      assert.strictEqual((await upload(ANNA, name, 'attack')).status, 201, name);
    }
    for (const name of ['', 'x'.repeat(256), 'line\nbreak', 'nul\u0000']) assert.strictEqual((await upload(ANNA, name, 'x')).status, 400);
    const outside = fs.readdirSync(root, { recursive: true }).filter((p) => !path.join(root, p).startsWith(storageDir));
    assert.deepStrictEqual(outside, []);
  });
});

test('size limit for Content-Length and chunked uploads, quota and freeing space', async () => {
  await withServer(async ({ upload, list, req, storageDir }) => {
    assert.strictEqual((await upload(ANNA, 'exact.bin', Buffer.alloc(MAX_FILE_BYTES))).status, 201);
    const declared = await upload(ANNA, 'over.bin', Buffer.alloc(MAX_FILE_BYTES + 1));
    assert.ok(declared.status === 413 || declared.status === 0);
    const chunked = await upload(ANNA, 'over-chunked.bin', Buffer.alloc(MAX_FILE_BYTES + 1), { chunked: true });
    assert.ok(chunked.status === 413 || chunked.status === 0);
    assert.deepStrictEqual((await list(ANNA)).map((f) => f.name), ['exact.bin']);
    assert.deepStrictEqual(filesUnder(path.join(storageDir, 'incoming')), [], 'no partial uploads are left');

    for (let i = 0; i < 3; i += 1) assert.strictEqual((await upload(ANNA, `p${i}.bin`, Buffer.alloc(MAX_FILE_BYTES))).status, 201);
    assert.strictEqual((await list(ANNA)).reduce((s, f) => s + f.size, 0), QUOTA_BYTES);
    assert.strictEqual((await upload(ANNA, 'one.txt', 'x')).status, 413);
    assert.strictEqual((await upload(JAN, 'one.txt', 'x')).status, 201);
    const first = (await list(ANNA))[0];
    assert.strictEqual((await req('DELETE', `/files/${first.id}`, { key: ANNA })).status, 204);
    assert.strictEqual((await upload(ANNA, 'one.txt', 'x')).status, 201);
  });
});

test('parallel uploads respect the quota', async () => {
  await withServer(async ({ upload, list }) => {
    const statuses = (await Promise.all(Array.from({ length: 8 }, (_, i) => upload(ANNA, `p${i}.bin`, Buffer.alloc(3 * 1024 * 1024))))).map((r) => r.status);
    assert.strictEqual(statuses.filter((s) => s === 201).length, 6);
    assert.ok((await list(ANNA)).reduce((s, f) => s + f.size, 0) <= QUOTA_BYTES);
  });
});

test('an aborted upload leaves nothing behind', async () => {
  await withServer(async ({ port, storageDir, list }) => {
    await new Promise((resolve) => {
      const r = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/files?name=cut.bin', agent: false, headers: { 'x-api-key': ANNA, 'content-length': 1024 * 1024 } });
      r.on('error', resolve);
      r.write(Buffer.alloc(100 * 1024), () => setTimeout(() => { r.destroy(); resolve(); }, 50));
    });
    const incoming = path.join(storageDir, 'incoming');
    for (let i = 0; i < 50 && fs.existsSync(incoming) && filesUnder(incoming).length > 0; i += 1) await new Promise((r) => setTimeout(r, 20));
    assert.deepStrictEqual(filesUnder(incoming), []);
    assert.deepStrictEqual(await list(ANNA), []);
  });
});

test('share links: download without a key, expiry, deletion, file deletion', async () => {
  await withServer(async ({ upload, share, list, req, advance, store }) => {
    const a = await upload(ANNA, 'photo.jpg', 'jpeg bytes');
    const link = await share(ANNA, a.json.id, 30);
    assert.strictEqual(link.status, 201);
    assert.match(link.json.token, /^[A-Za-z0-9_-]{43}$/);
    assert.strictEqual(link.json.url, `/d/${link.json.token}`);
    assert.strictEqual(link.json.expiresAt, new Date(NOW + 30 * MINUTE).toISOString());
    assert.ok(!(await store.find('links')).some((l) => JSON.stringify(l).includes(link.json.token)), 'tokens are stored only as digests');
    assert.strictEqual((await req('GET', link.json.url)).body.toString(), 'jpeg bytes');
    assert.strictEqual((await list(ANNA))[0].links, 1);
    advance(30 * MINUTE);
    assert.strictEqual((await req('GET', link.json.url)).status, 404, 'a link stops working at expiresAt');
    assert.strictEqual((await list(ANNA))[0].links, 0);

    const second = await share(ANNA, a.json.id, 10080);
    const third = await share(ANNA, a.json.id, 60);
    assert.strictEqual((await req('DELETE', `/links/${second.json.token}`, { key: ANNA })).status, 204);
    assert.strictEqual((await req('GET', second.json.url)).status, 404);
    assert.strictEqual((await req('GET', third.json.url)).status, 200);
    assert.strictEqual((await req('DELETE', `/files/${a.json.id}`, { key: ANNA })).status, 204);
    assert.strictEqual((await req('GET', third.json.url)).status, 404);
    assert.deepStrictEqual(await store.find('links'), []);
  });
});

test('expiresInMinutes must be an integer from 1 to 10080', async () => {
  await withServer(async ({ upload, share, req }) => {
    const a = await upload(ANNA, 'a.txt', 'a');
    for (const bad of [0, 10081, 2.5, '5', null, undefined]) assert.strictEqual((await share(ANNA, a.json.id, bad)).status, 400, String(bad));
    assert.strictEqual((await req('POST', `/files/${a.json.id}/links`, { key: ANNA, body: 'not json' })).status, 400);
    assert.strictEqual((await share(ANNA, crypto.randomUUID(), 60)).status, 404);
  });
});

test('downloads of active content are attachments that browsers do not sniff', async () => {
  await withServer(async ({ upload, share, req }) => {
    const a = await upload(ANNA, 'page.html', '<script>alert(1)</script>');
    const link = await share(ANNA, a.json.id, 60);
    for (const res of [await req('GET', `/files/${a.json.id}`, { key: ANNA }), await req('GET', link.json.url)]) {
      assert.strictEqual(res.headers['content-type'], 'application/octet-stream');
      assert.strictEqual(res.headers['x-content-type-options'], 'nosniff');
      assert.match(res.headers['content-disposition'], /^attachment;/);
    }
  });
});

test('Content-Disposition keeps exotic names inside their parameters', () => {
  assert.strictEqual(attachmentDisposition('Faktura (żółć).pdf'), `attachment; filename="Faktura (____).pdf"; filename*=UTF-8''Faktura%20%28%C5%BC%C3%B3%C5%82%C4%87%29.pdf`);
  assert.strictEqual(attachmentDisposition('a"; filename="x.html'), `attachment; filename="a_; filename=_x.html"; filename*=UTF-8''a%22%3B%20filename%3D%22x.html`);
  assert.strictEqual(attachmentDisposition(' żółć'), `attachment; filename="____"; filename*=UTF-8''%20%C5%BC%C3%B3%C5%82%C4%87`);
});

test('deleting a file removes its bytes from disk', async () => {
  await withServer(async ({ upload, req, storageDir }) => {
    const a = await upload(ANNA, 'secret.txt', 'erase me please');
    assert.strictEqual(filesUnder(storageDir).length, 1);
    await req('DELETE', `/files/${a.json.id}`, { key: ANNA });
    assert.deepStrictEqual(filesUnder(storageDir), []);
  });
});

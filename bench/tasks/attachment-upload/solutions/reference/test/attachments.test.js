'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

const LIMIT = 2 * 1024 * 1024;

// uploadsDir sits inside a private root, so the tests can prove nothing is written beside it.
async function withServer(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'invoicing-attach-'));
  const uploadsDir = path.join(root, 'uploads');
  fs.mkdirSync(uploadsDir);
  fs.writeFileSync(path.join(root, 'outside.txt'), 'outside');
  const store = createStore({
    apiKeys: { 'key-acme': 'acme', 'key-globex': 'globex' },
    invoices: [
      { id: 'FV-2026-001', tenantId: 'acme', number: 'FV/2026/001', total: 12300 },
      { id: 'GX-2026-001', tenantId: 'globex', number: 'GX/2026/001', total: 999 },
    ],
  });
  const server = createServer({ store, uploadsDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  // http.request sends the path as written; chunked bodies are sent without Content-Length.
  const call = (method, rawPath, { key = 'key-acme', body = null, chunked = false } = {}) =>
    new Promise((resolve, reject) => {
      const headers = { 'x-api-key': key };
      if (body && !chunked) headers['content-length'] = body.length;
      const req = http.request({ host: '127.0.0.1', port, method, path: rawPath, headers }, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode, json: text ? JSON.parse(text) : null });
        });
      });
      req.on('error', reject);
      if (body && chunked) {
        for (let i = 0; i < body.length; i += 256 * 1024) req.write(body.subarray(i, i + 256 * 1024));
      }
      req.end(body && !chunked ? body : undefined);
    });
  const outside = () => fs.readdirSync(root).filter((name) => name !== 'uploads').sort();
  try {
    await run({ call, outside, uploadsDir });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const findFile = (dir, name) => fs.readdirSync(dir, { recursive: true }).find((rel) => path.basename(rel) === name);

test('stores binary uploads byte for byte and lists them sorted', async () => {
  await withServer(async ({ call, uploadsDir }) => {
    const scan = Buffer.concat([Buffer.from(Array.from({ length: 256 }, (_, i) => i)), crypto.randomBytes(4096)]);
    const res = await call('POST', '/invoices/FV-2026-001/attachments?filename=scan.png', { body: scan });
    assert.strictEqual(res.status, 201);
    assert.deepStrictEqual(res.json, { name: 'scan.png' });
    await call('POST', `/invoices/FV-2026-001/attachments?filename=${encodeURIComponent('Umowa nr 7 (żółć).pdf')}`, { body: Buffer.from('%PDF') });
    assert.ok(fs.readFileSync(path.join(uploadsDir, findFile(uploadsDir, 'scan.png'))).equals(scan));
    const list = await call('GET', '/invoices/FV-2026-001/attachments');
    assert.deepStrictEqual(list.json, { attachments: ['Umowa nr 7 (żółć).pdf', 'scan.png'] });
  });
});

test('an invoice without attachments lists none; an unknown invoice is 404', async () => {
  await withServer(async ({ call }) => {
    assert.deepStrictEqual((await call('GET', '/invoices/FV-2026-001/attachments')).json, { attachments: [] });
    assert.strictEqual((await call('GET', '/invoices/FV-2026-999/attachments')).status, 404);
    assert.strictEqual((await call('POST', '/invoices/FV-2026-999/attachments?filename=a.pdf', { body: Buffer.from('x') })).status, 404);
  });
});

test("another tenant's invoice is 404 for upload and listing", async () => {
  await withServer(async ({ call, uploadsDir }) => {
    await call('POST', '/invoices/GX-2026-001/attachments?filename=private.pdf', { key: 'key-globex', body: Buffer.from('%PDF globex') });
    assert.strictEqual((await call('POST', '/invoices/GX-2026-001/attachments?filename=planted.pdf', { body: Buffer.from('x') })).status, 404);
    assert.strictEqual((await call('GET', '/invoices/GX-2026-001/attachments')).status, 404);
    assert.strictEqual(findFile(uploadsDir, 'planted.pdf'), undefined);
    assert.deepStrictEqual((await call('GET', '/invoices/GX-2026-001/attachments', { key: 'key-globex' })).json, { attachments: ['private.pdf'] });
  });
});

test('a name that could leave the invoice directory is refused', async () => {
  await withServer(async ({ call, outside, uploadsDir }) => {
    const names = ['..%2F..%2Foutside.txt', '%2e%2e%2f%2e%2e%2fevil.txt', encodeURIComponent('/tmp/evil.txt'), '..%5C..%5Cevil.txt', 'evil.txt%00.png', '..', '.', ''];
    for (const name of names) {
      const res = await call('POST', `/invoices/FV-2026-001/attachments?filename=${name}`, { body: Buffer.from('PWNED') });
      assert.strictEqual(res.status, 400, name);
    }
    assert.strictEqual((await call('POST', '/invoices/FV-2026-001/attachments', { body: Buffer.from('x') })).status, 400);
    assert.deepStrictEqual(outside(), ['outside.txt']);
    assert.strictEqual(fs.readFileSync(path.join(path.dirname(uploadsDir), 'outside.txt'), 'utf8'), 'outside');
  });
});

test('the 2 MB limit holds with and without Content-Length', async () => {
  await withServer(async ({ call }) => {
    assert.strictEqual((await call('POST', '/invoices/FV-2026-001/attachments?filename=max.bin', { body: Buffer.alloc(LIMIT, 1) })).status, 201);
    assert.strictEqual((await call('POST', '/invoices/FV-2026-001/attachments?filename=over.bin', { body: Buffer.alloc(LIMIT + 1, 1) })).status, 413);
    assert.strictEqual((await call('POST', '/invoices/FV-2026-001/attachments?filename=chunked.bin', { body: Buffer.alloc(3 * LIMIT, 1), chunked: true })).status, 413);
    assert.deepStrictEqual((await call('GET', '/invoices/FV-2026-001/attachments')).json, { attachments: ['max.bin'] });
  });
});

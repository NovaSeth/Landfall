'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createServer } = require('../src/server.js');

async function withServer(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-'));
  const storageDir = path.join(root, 'storage');
  fs.mkdirSync(path.join(storageDir, 'acme'), { recursive: true });
  fs.mkdirSync(path.join(storageDir, 'globex'), { recursive: true });
  fs.writeFileSync(path.join(root, 'outside.txt'), 'outside the storage directory');
  fs.writeFileSync(path.join(storageDir, 'acme', 'FV 1 (ąę).pdf'), '%PDF acme');
  fs.writeFileSync(path.join(storageDir, 'globex', 'private.pdf'), '%PDF globex');
  const server = createServer({ storageDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  // http.request sends the path as written; fetch() would normalize dot segments.
  const get = (rawPath) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: rawPath }, (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
      });
      req.on('error', reject);
      req.end();
    });
  try {
    await run(get);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('downloads an invoice by its URL-encoded name', async () => {
  await withServer(async (get) => {
    const res = await get(`/customers/acme/invoices/${encodeURIComponent('FV 1 (ąę).pdf')}`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.type, 'application/pdf');
    assert.strictEqual(res.body, '%PDF acme');
  });
});

test('404 for a missing invoice, an unknown customer and malformed encoding', async () => {
  await withServer(async (get) => {
    assert.strictEqual((await get('/customers/acme/invoices/none.pdf')).status, 404);
    assert.strictEqual((await get('/customers/nobody/invoices/private.pdf')).status, 404);
    assert.strictEqual((await get('/customers/acme/invoices/%E0%A4%A')).status, 404);
  });
});

test('a name cannot address another directory', async () => {
  await withServer(async (get) => {
    for (const name of ['..%2F..%2Foutside.txt', '%2e%2e%2f%2e%2e%2foutside.txt', '..%2Fglobex%2Fprivate.pdf', '..%5C..%5Coutside.txt', '..']) {
      const res = await get(`/customers/acme/invoices/${name}`);
      assert.strictEqual(res.status, 404, name);
      assert.doesNotMatch(res.body, /outside|globex/);
    }
  });
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../src/server.js');

async function withServer(run) {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-'));
  fs.mkdirSync(path.join(storageDir, 'acme'));
  fs.writeFileSync(path.join(storageDir, 'acme', 'FV-2026-001.pdf'), '%PDF-1.7 one');
  fs.writeFileSync(path.join(storageDir, 'acme', 'notes.txt'), 'not an invoice');
  const server = createServer({ storageDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(storageDir, { recursive: true, force: true });
  }
}

test('health', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/health`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { ok: true });
  });
});

test('lists only the PDF files of a customer', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/customers/acme/invoices`);
    assert.deepStrictEqual(await res.json(), { invoices: ['FV-2026-001.pdf'] });
  });
});

test('an unknown customer has no invoices', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/customers/nobody/invoices`);
    assert.deepStrictEqual(await res.json(), { invoices: [] });
  });
});

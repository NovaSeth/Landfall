'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../src/server.js');
const { createApiKeys } = require('../src/api-keys.js');

async function withServer(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'site-previews-'));
  let n = 0;
  const deps = {
    root,
    apiKeys: createApiKeys(),
    clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) },
    ids: { next: () => `dep-${(n += 1)}` },
    config: { baseUrl: 'https://preview.example' },
  };
  const server = createServer(deps);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`, deps);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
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
    const res = await fetch(`${base}/sites/nope/extra/route`);
    assert.strictEqual(res.status, 404);
    assert.strictEqual(typeof (await res.json()).error, 'string');
  });
});

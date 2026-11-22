'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { loadConfig } = require('../src/config.js');

async function withServer(run) {
  const server = createServer({ config: loadConfig({ SSO_SECRET: 'test-secret' }), now: () => 1_800_000_000 });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('health', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/health`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { ok: true });
  });
});

test('/me without credentials is 401', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/me`);
    assert.strictEqual(res.status, 401);
  });
});

test('configuration comes from the environment', () => {
  assert.deepStrictEqual(loadConfig({ PORT: '9000', SSO_SECRET: 's3cret' }), { port: 9000, ssoSecret: 's3cret' });
  assert.strictEqual(loadConfig({}).port, 8080);
});

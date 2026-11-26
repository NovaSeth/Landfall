'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

async function withServer(run) {
  const apiKeys = createApiKeys();
  const key = apiKeys.issue('user_1');
  const server = createServer({ store: createStore(), apiKeys, clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, path, { body, headers = {} } = {}) => fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${key}`, ...headers }, body });
  try {
    await run(call);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('a Cyrillic file name downloads', async () => {
  await withServer(async (call) => {
    const project = await (await call('POST', '/projects', { body: JSON.stringify({ name: 'Київ' }), headers: { 'content-type': 'application/json' } })).json();
    const file = await (await call('POST', `/projects/${project.id}/files`, { body: 'hello', headers: { 'x-filename': encodeURIComponent('Звіт.pdf') } })).json();
    const res = await call('GET', `/files/${file.id}/download`);
    assert.strictEqual(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /filename\*=UTF-8''%D0%97%D0%B2%D1%96%D1%82\.pdf/);
    assert.strictEqual(await res.text(), 'hello');
  });
});

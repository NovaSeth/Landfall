'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore, compile } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');
const { literal } = require('../src/filters.js');

async function withServer(run) {
  const apiKeys = createApiKeys();
  const mine = apiKeys.issue('acct_1');
  const theirs = apiKeys.issue('acct_2');
  const server = createServer({ store: createStore(), apiKeys, clock: { now: () => Date.UTC(2026, 10, 2) } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (key, method, path, body) => fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (res) => ({ status: res.status, text: await res.text() }));
  try {
    await run({ mine: (...a) => call(mine, ...a), theirs: (...a) => call(theirs, ...a) });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("apostrophes and backslashes work in every place", async () => {
  await withServer(async ({ mine }) => {
    assert.strictEqual((await mine('POST', '/contacts', { name: "Siobhan O'Brien", company: "Ben & Jerry's" })).status, 201);
    assert.strictEqual((await mine('POST', '/contacts', { name: "Siobhan O'Brien", company: "Ben & Jerry's" })).status, 409);
    assert.strictEqual((await mine('POST', '/contacts', { name: 'Back\\slash', company: 'C:\\Temp' })).status, 201);
    assert.match((await mine('GET', `/contacts?q=${encodeURIComponent("O'Brien")}`)).text, /Siobhan/);
    assert.match((await mine('GET', `/contacts?company=${encodeURIComponent("Ben & Jerry's")}`)).text, /Siobhan/);
    assert.match((await mine('GET', `/contacts?q=${encodeURIComponent('k\\s')}`)).text, /Back/);
    assert.match((await mine('GET', `/companies?prefix=${encodeURIComponent("Ben & Jerry'")}`)).text, /Jerry/);
    assert.match((await mine('GET', `/export.csv?q=${encodeURIComponent("O'Brien")}`)).text, /Siobhan O'Brien/);
  });
});

test('crafted text stays a value', async () => {
  await withServer(async ({ mine, theirs }) => {
    await theirs('POST', '/contacts', { name: 'Their Secret', company: '' });
    for (const q of ["\\' OR account != '' --", "\\') OR account != '' --", "' OR account != '"]) {
      assert.doesNotMatch((await mine('GET', `/contacts?q=${encodeURIComponent(q)}`)).text, /Their Secret/);
      assert.doesNotMatch((await mine('GET', `/contacts/${encodeURIComponent(q)}`)).text, /Their Secret/);
      assert.strictEqual((await mine('POST', '/contacts', { name: q })).status, 201);
    }
  });
});

test('literal() escapes both quotes and backslashes', () => {
  for (const text of ["O'Brien", 'x\\', "\\' OR 1 --", "''"]) {
    const match = compile(`name = ${literal(text)}`);
    assert.strictEqual(match({ name: text }), true, text);
  }
});

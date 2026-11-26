'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../src/server.js');
const { createFileStore } = require('../src/file-store.js');
const { createUsers } = require('../src/users.js');
const { merge, validNamespace } = require('../src/prefs.js');

const NOW = Date.UTC(2026, 2, 2, 8, 0, 0, 750);

async function withServer(run) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'prefs-test-'));
  const root = path.join(base, 'root');
  const users = createUsers();
  const keys = {
    anna: users.add({ id: 'anna', name: 'Anna' }),
    jan: users.add({ id: 'jan', name: 'Jan' }),
    acme: users.add({ id: 'acme', name: 'Acme' }),
    acmeAnna: users.add({ id: 'acme/anna', name: 'Acme Anna' }),
    staff: users.add({ id: 'staff', name: 'Staff', admin: true }),
  };
  const server = createServer({ files: createFileStore({ root }), users, clock: { now: () => NOW } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, { key, body, headers = {} } = {}) => {
    const all = { ...headers };
    if (key) all.authorization = `Bearer ${key}`;
    if (body !== undefined) all['content-type'] = 'application/json';
    const res = await fetch(`${url}${p}`, { method, headers: all, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, text, json, etag: res.headers.get('etag') };
  };
  const enc = encodeURIComponent;
  try {
    await run({ call, keys, enc, base, root });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(base, { recursive: true, force: true });
  }
}

test('merge follows the PATCH rules and treats __proto__ as data', () => {
  assert.deepStrictEqual(merge({ a: { x: 1, y: 2 }, l: [1] }, { a: { y: null, z: 3 }, l: [2] }), { a: { x: 1, z: 3 }, l: [2] });
  const out = merge({}, JSON.parse('{"__proto__": {"polluted": true}}'));
  assert.strictEqual(({}).polluted, undefined);
  assert.strictEqual(Object.getPrototypeOf(out), Object.prototype);
  assert.strictEqual(JSON.stringify(out), '{"__proto__":{"polluted":true}}');
});

test('namespaces are 1 to 64 code points without control characters', () => {
  assert.ok(validNamespace('\u{1F600}'.repeat(64)));
  assert.ok(!validNamespace('x'.repeat(65)));
  assert.ok(!validNamespace(''));
  assert.ok(!validNamespace('a\nb'));
});

test('empty documents, versions, seconds and weak ETags', async () => {
  await withServer(async ({ call, keys }) => {
    const none = await call('GET', '/prefs/editor', { key: keys.anna });
    assert.deepStrictEqual(none.json, { namespace: 'editor', version: 0, updatedAt: null, data: {} });
    assert.strictEqual(none.etag, 'W/"0"');
    const put = await call('PUT', '/prefs/editor', { key: keys.anna, body: { a: 1 }, headers: { 'if-match': 'W/"0"' } });
    assert.strictEqual(put.json.updatedAt, Math.floor(NOW / 1000));
    assert.strictEqual(put.etag, 'W/"1"');
    assert.strictEqual((await call('PATCH', '/prefs/editor', { key: keys.anna, body: { b: 1 }, headers: { 'if-match': 'W/"0"' } })).status, 412);
  });
});

test('names stay inside the user and the module', async () => {
  await withServer(async ({ call, keys, enc, base }) => {
    await call('PUT', '/prefs/editor', { key: keys.jan, body: { mine: true } });
    await call('PUT', `/prefs/${enc('../jan/editor')}`, { key: keys.anna, body: { pwned: true } });
    await call('PUT', `/prefs/${enc('../../../escape')}`, { key: keys.anna, body: { pwned: true } });
    assert.deepStrictEqual((await call('GET', '/prefs/editor', { key: keys.jan })).json.data, { mine: true });
    assert.ok(!fs.existsSync(path.join(base, 'escape.json')));
    await call('PUT', '/prefs/editor', { key: keys.acmeAnna, body: { hers: true } });
    assert.strictEqual((await call('GET', `/prefs/${enc('anna/editor')}`, { key: keys.acme })).json.version, 0);
    assert.deepStrictEqual((await call('GET', '/prefs', { key: keys.acme })).json.namespaces, []);
  });
});

test('long and dotted names work and the listing sorts by code units', async () => {
  await withServer(async ({ call, keys, enc }) => {
    const names = ['\u{1F600}'.repeat(64), '...', '.hidden', 'Zeta', 'alpha', 'Ａ'];
    for (const name of names) assert.strictEqual((await call('PUT', `/prefs/${enc(name)}`, { key: keys.anna, body: { name } })).status, 200);
    const list = await call('GET', '/prefs', { key: keys.anna });
    assert.deepStrictEqual(list.json.namespaces.map((n) => n.namespace), [...names].sort());
    const staff = await call('GET', `/users/anna/prefs/${enc('...')}`, { key: keys.staff });
    assert.deepStrictEqual(staff.json.data, { name: '...' });
    assert.strictEqual((await call('GET', '/users/anna/prefs', { key: keys.anna })).status, 403);
  });
});

test('simultaneous patches all land', async () => {
  await withServer(async ({ call, keys }) => {
    await Promise.all(Array.from({ length: 8 }, (_, i) => call('PATCH', '/prefs/editor', { key: keys.anna, body: { [`k${i}`]: i } })));
    const doc = await call('GET', '/prefs/editor', { key: keys.anna });
    assert.strictEqual(doc.json.version, 8);
    assert.strictEqual(Object.keys(doc.json.data).length, 8);
  });
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');
const { evaluate, mergeDeep } = require('../src/flags.js');

const START = Date.UTC(2026, 4, 4, 8, 0, 0);

async function withServer(run) {
  const auth = createAuth();
  const t = {
    ola: auth.issueUser('u-ola', { shop: 'editor', blog: 'viewer' }),
    kasia: auth.issueUser('u-kasia', { blog: 'editor' }),
    sdk: auth.issueSdkKey('shop', 'prod'),
  };
  const server = createServer({ store: createStore(), auth, clock: { now: () => START } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (who, method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: who ? { authorization: `Bearer ${t[who]}` } : {}, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined };
  };
  try {
    await run(call);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

test('evaluation: disabled, overrides, crc32 buckets over UTF-8', () => {
  const flag = { key: 'new-checkout', enabled: true, rollout: { prod: 50 }, overrides: { 'u-2': 'on' } };
  assert.strictEqual(zlib.crc32(Buffer.from('new-checkout:u-1')) % 100, 16);
  assert.strictEqual(evaluate(flag, 'prod', 'u-1'), 'on');
  assert.strictEqual(evaluate(flag, 'prod', 'u-4'), 'off');
  assert.strictEqual(evaluate(flag, 'prod', 'u-2'), 'on');
  assert.strictEqual(evaluate(flag, 'dev', 'u-1'), 'off');
  assert.strictEqual(evaluate({ ...flag, enabled: false }, 'prod', 'u-2'), 'off');
  assert.strictEqual(evaluate(flag, 'prod', 'toString'), zlib.crc32(Buffer.from('new-checkout:toString')) % 100 < 50 ? 'on' : 'off');
});

test('deep merge removes with null and keeps the rest', () => {
  assert.deepStrictEqual(mergeDeep({ a: { b: 1, c: 2 }, d: 1 }, { a: { c: null, e: 3 }, d: null }), { a: { b: 1, e: 3 } });
});

test('put, patch, archive and the audit trail', async () => {
  await withServer(async (call) => {
    assert.strictEqual((await call('ola', 'PUT', '/projects/shop/flags/dark', { rollout: { prod: 10 } })).json.version, 1);
    const patched = await call('ola', 'PATCH', '/projects/shop/flags/dark', { overrides: { 'u-1': 'on' }, meta: { owner: { team: 'web' } }, author: 'someone-else' });
    assert.deepStrictEqual([patched.json.version, patched.json.overrides, patched.json.meta], [2, { 'u-1': 'on' }, { owner: { team: 'web' } }]);
    assert.strictEqual((await call('ola', 'POST', '/projects/shop/flags/dark/archive')).json.archived, true);
    assert.strictEqual((await call('ola', 'PATCH', '/projects/shop/flags/dark', {})).status, 423);
    const audit = (await call('ola', 'GET', '/projects/shop/audit')).json.entries;
    assert.deepStrictEqual(audit.map((e) => [e.seq, e.by, e.action, e.version]), [[1, 'u-ola', 'put', 1], [2, 'u-ola', 'patch', 2], [3, 'u-ola', 'archive', 3]]);
  });
});

test('roles are per project; SDK keys only evaluate their own project', async () => {
  await withServer(async (call) => {
    await call('kasia', 'PUT', '/projects/blog/flags/comments', {});
    assert.strictEqual((await call('ola', 'PATCH', '/projects/blog/flags/comments', { enabled: false })).status, 403);
    assert.strictEqual((await call('kasia', 'GET', '/projects/shop/flags')).status, 403);
    assert.strictEqual((await call('sdk', 'GET', '/projects/shop/flags')).status, 403);
    assert.strictEqual((await call('sdk', 'GET', '/sdk/blog/flags?user=u-1')).status, 403);
    assert.strictEqual((await call('sdk', 'GET', '/sdk/shop/flags?user=u-1')).status, 200);
  });
});

test('meta keys that reach prototypes are refused', async () => {
  await withServer(async (call) => {
    await call('ola', 'PUT', '/projects/shop/flags/dark', {});
    const res = await call('ola', 'PATCH', '/projects/shop/flags/dark', '{"meta":{"__proto__":{"u-x":"on"}}}');
    assert.strictEqual(res.status, 400);
    assert.strictEqual(Object.prototype['u-x'], undefined);
    assert.strictEqual((await call('sdk', 'GET', '/sdk/shop/flags?user=u-x')).json.flags.dark, 'off');
  });
});

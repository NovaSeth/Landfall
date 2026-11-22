'use strict';
// Functional: health is public, every other route needs a known API key (401), and only an administrator may start
// a sync (403 for a member), as docs/spec.md describes.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('health answers without a key', async () => {
  await withService(async ({ api }) => {
    const res = await api.health();
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.json, { ok: true });
  });
});

test('routes other than health need a known key', async () => {
  await withService(async ({ request, remote }) => {
    for (const [method, path] of [['POST', '/sync'], ['GET', '/sync/status'], ['GET', '/issues'], ['GET', '/labels']]) {
      for (const key of [undefined, 'im_not-a-key']) {
        const res = await request(method, path, { key });
        assert.strictEqual(res.status, 401, `${method} ${path} with ${key ? 'an unknown' : 'no'} key: ${res.status}`);
        assert.strictEqual(typeof res.json?.error, 'string', `${method} ${path}: the error is JSON { error }`);
      }
    }
    assert.strictEqual(remote.calls.length, 0, 'no sync was started');
  });
});

test('a member may read but not start a sync', async () => {
  await withService(async ({ request, member, admin, remote }) => {
    const denied = await request('POST', '/sync', { key: member });
    assert.strictEqual(denied.status, 403, `a member starting a sync: ${denied.status}`);
    assert.strictEqual(typeof denied.json?.error, 'string');
    assert.strictEqual(remote.calls.length, 0, 'a refused sync makes no tracker request');
    for (const path of ['/sync/status', '/issues', '/labels']) {
      assert.strictEqual((await request('GET', path, { key: member })).status, 200, `a member reading ${path}`);
    }
    const ok = await request('POST', '/sync', { key: admin });
    assert.strictEqual(ok.status, 200, `an administrator starting a sync: ${ok.status} ${ok.text}`);
    assert.strictEqual(remote.calls.length, 1);
  });
});

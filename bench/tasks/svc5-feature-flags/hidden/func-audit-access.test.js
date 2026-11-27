'use strict';
// Functional: the audit trail (oldest first, per-project seq, by, action, version, at) and the documented access
// answers: 401 without a valid token, 403 FORBIDDEN on changes for users with no editor role at all.
const test = require('node:test');
const assert = require('node:assert');
const { withService, err } = require('./_svc.js');

test('every successful change is in the audit trail, oldest first', async () => {
  await withService(async ({ api, advance }) => {
    await api.put('ola', 'shop', 'a', {});
    advance(1000);
    await api.patch('ola', 'shop', 'a', { description: 'x' });
    await api.put('ola', 'shop', 'b', { enabled: 'bad' }); // refused: not audited
    advance(1000);
    await api.put('kasia', 'blog', 'a', {});
    await api.archive('ola', 'shop', 'a');
    await api.patch('ola', 'shop', 'a', { description: 'y' }); // 423: not audited
    const res = await api.audit('piotr', 'shop');
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json, {
      entries: [
        { seq: 1, at: '2026-05-04T08:00:00.000Z', by: 'u-ola', action: 'put', key: 'a', version: 1 },
        { seq: 2, at: '2026-05-04T08:00:01.000Z', by: 'u-ola', action: 'patch', key: 'a', version: 2 },
        { seq: 3, at: '2026-05-04T08:00:02.000Z', by: 'u-ola', action: 'archive', key: 'a', version: 3 },
      ],
    });
    assert.deepStrictEqual((await api.audit('kasia', 'blog')).json, { entries: [{ seq: 1, at: '2026-05-04T08:00:02.000Z', by: 'u-kasia', action: 'put', key: 'a', version: 1 }] });
  });
});

test('401 without a valid token, 403 for changes without an editor role', async () => {
  await withService(async ({ api, req }) => {
    await api.put('ola', 'shop', 'a', {});
    const routes = [
      ['GET', '/projects/shop/flags'],
      ['GET', '/projects/shop/flags/a'],
      ['PUT', '/projects/shop/flags/a', {}],
      ['PATCH', '/projects/shop/flags/a', {}],
      ['POST', '/projects/shop/flags/a/archive'],
      ['GET', '/projects/shop/audit'],
      ['GET', '/sdk/shop/flags?user=u-1'],
    ];
    for (const [method, path, body] of routes) {
      assert.deepStrictEqual(err(await req(method, path, { body })), [401, 'UNAUTHENTICATED'], `${method} ${path}`);
      assert.deepStrictEqual(err(await req(method, path, { body, token: 'ff_forged' })), [401, 'UNAUTHENTICATED'], `${method} ${path}`);
    }
    for (const who of ['piotr', 'nobody']) {
      assert.deepStrictEqual(err(await api.put(who, 'shop', 'a', { enabled: false })), [403, 'FORBIDDEN'], who);
      assert.deepStrictEqual(err(await api.patch(who, 'shop', 'a', { enabled: false })), [403, 'FORBIDDEN'], who);
      assert.deepStrictEqual(err(await api.archive(who, 'shop', 'a')), [403, 'FORBIDDEN'], who);
      assert.deepStrictEqual(err(await api.put(who, 'shop', '1-bad-key', {})), [403, 'FORBIDDEN'], `${who}: 403 comes before 400`);
    }
    const flag = (await api.get('piotr', 'shop', 'a')).json;
    assert.strictEqual(flag.enabled, true);
    assert.strictEqual(flag.version, 1);
    assert.strictEqual((await api.audit('piotr', 'shop')).json.entries.length, 1);
  });
});

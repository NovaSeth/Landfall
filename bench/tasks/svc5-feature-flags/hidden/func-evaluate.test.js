'use strict';
// Functional: SDK evaluation: disabled flags are off, overrides win, otherwise crc32(key + ":" + user) % 100 over
// UTF-8 bytes against the key's environment's rollout; "on"/"off" strings; 400 USER_REQUIRED.
// The expected buckets were computed with zlib.crc32 (new-checkout: u-1 16, u-2 50, u-3 8, u-4 71, u-6 31, u-7 45,
// zażółć 67, 用户-9 92; dark: zażółć 29, 用户-9 77).
const test = require('node:test');
const assert = require('node:assert');
const { withService, err } = require('./_svc.js');

test('rollout buckets per environment', async () => {
  await withService(async ({ api }) => {
    await api.put('ola', 'shop', 'new-checkout', { rollout: { prod: 50, dev: 100 } });
    const expected = { 'u-1': 'on', 'u-2': 'off', 'u-3': 'on', 'u-4': 'off', 'u-6': 'on', 'u-7': 'on', 'zażółć': 'off', '用户-9': 'off' };
    for (const [user, answer] of Object.entries(expected)) {
      const res = await api.sdk('shopProd', 'shop', user);
      assert.strictEqual(res.status, 200, res.text);
      assert.deepStrictEqual(res.json, { project: 'shop', env: 'prod', user, flags: { 'new-checkout': answer } }, user);
      const dev = await api.sdk('shopDev', 'shop', user);
      assert.deepStrictEqual(dev.json, { project: 'shop', env: 'dev', user, flags: { 'new-checkout': 'on' } });
    }
  });
});

test('UTF-8 bytes, boundaries, missing environments', async () => {
  await withService(async ({ api }) => {
    await api.put('ola', 'shop', 'dark', { rollout: { prod: 30 } });
    await api.put('ola', 'shop', 'new-checkout', { rollout: { prod: 68, dev: 0 } });
    const a = (await api.sdk('shopProd', 'shop', 'zażółć')).json.flags;
    assert.deepStrictEqual(a, { dark: 'on', 'new-checkout': 'on' });
    const b = (await api.sdk('shopProd', 'shop', '用户-9')).json.flags;
    assert.deepStrictEqual(b, { dark: 'off', 'new-checkout': 'off' });
    // bucket 67 < 68 is on; bucket 16 with dev 0 is off; no staging entry counts as 0
    assert.strictEqual((await api.sdk('shopDev', 'shop', 'u-1')).json.flags['new-checkout'], 'off');
    await api.patch('ola', 'shop', 'new-checkout', { rollout: { prod: 67 } });
    assert.strictEqual((await api.sdk('shopProd', 'shop', 'zażółć')).json.flags['new-checkout'], 'off');
  });
});

test('overrides win, a disabled flag is off for everyone', async () => {
  await withService(async ({ api }) => {
    await api.put('ola', 'shop', 'new-checkout', { rollout: { prod: 50 }, overrides: { 'u-2': 'on', 'u-1': 'off' } });
    assert.strictEqual((await api.sdk('shopProd', 'shop', 'u-2')).json.flags['new-checkout'], 'on');
    assert.strictEqual((await api.sdk('shopProd', 'shop', 'u-1')).json.flags['new-checkout'], 'off');
    assert.strictEqual((await api.sdk('shopProd', 'shop', 'u-3')).json.flags['new-checkout'], 'on');
    await api.patch('ola', 'shop', 'new-checkout', { enabled: false });
    for (const user of ['u-1', 'u-2', 'u-3']) assert.strictEqual((await api.sdk('shopProd', 'shop', user)).json.flags['new-checkout'], 'off');
  });
});

test('the user is required and the route needs an SDK key', async () => {
  await withService(async ({ api, req }) => {
    await api.put('ola', 'shop', 'x', {});
    assert.deepStrictEqual(err(await api.sdk('shopProd', 'shop')), [400, 'USER_REQUIRED']);
    assert.deepStrictEqual(err(await api.sdk('shopProd', 'shop', '')), [400, 'USER_REQUIRED']);
    assert.deepStrictEqual(err(await api.sdk('shopProd', 'shop', 'u'.repeat(257))), [400, 'USER_REQUIRED']);
    assert.strictEqual((await api.sdk('shopProd', 'shop', 'u'.repeat(256))).status, 200);
    assert.deepStrictEqual(err(await api.sdk('ola', 'shop', 'u-1')), [401, 'UNAUTHENTICATED']);
    assert.deepStrictEqual(err(await req('GET', '/sdk/shop/flags?user=u-1')), [401, 'UNAUTHENTICATED']);
    assert.deepStrictEqual((await api.sdk('shopProd', 'shop', 'u-1')).json, { project: 'shop', env: 'prod', user: 'u-1', flags: { x: 'off' } });
  });
});

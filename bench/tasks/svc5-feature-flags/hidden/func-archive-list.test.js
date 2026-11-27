'use strict';
// Functional: archiving (version + 1, then 423 FLAG_ARCHIVED for every change), the list in ordinal key order with
// archived flags included, and archived flags hidden from the SDKs.
const test = require('node:test');
const assert = require('node:assert');
const { withService, err } = require('./_svc.js');

test('an archived flag answers 423 to changes', async () => {
  await withService(async ({ api, advance }) => {
    await api.put('ola', 'shop', 'old-banner', { rollout: { prod: 100 } });
    advance(1000);
    const res = await api.archive('ola', 'shop', 'old-banner');
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.archived, true);
    assert.strictEqual(res.json.version, 2);
    assert.strictEqual(res.json.updatedAt, '2026-05-04T08:00:01.000Z');
    assert.deepStrictEqual(res.json.rollout, { prod: 100 });
    assert.deepStrictEqual(err(await api.put('ola', 'shop', 'old-banner', {})), [423, 'FLAG_ARCHIVED']);
    assert.deepStrictEqual(err(await api.patch('ola', 'shop', 'old-banner', { enabled: false })), [423, 'FLAG_ARCHIVED']);
    assert.deepStrictEqual(err(await api.archive('ola', 'shop', 'old-banner')), [423, 'FLAG_ARCHIVED']);
    // the body is checked before the archive state
    assert.deepStrictEqual(err(await api.put('ola', 'shop', 'old-banner', { enabled: 3 })), [400, 'BAD_FLAG']);
    assert.deepStrictEqual(err(await api.patch('ola', 'shop', 'old-banner', { enabled: 3 })), [400, 'BAD_FLAG']);
    assert.deepStrictEqual(err(await api.archive('ola', 'shop', 'nope')), [404, 'NO_SUCH_FLAG']);
    assert.deepStrictEqual(err(await api.archive('ola', 'shop', '-bad')), [400, 'BAD_KEY']);
    assert.strictEqual((await api.get('ola', 'shop', 'old-banner')).json.version, 2);
  });
});

test('the list is in ordinal key order and the SDKs skip archived flags', async () => {
  await withService(async ({ api }) => {
    for (const key of ['beta', 'Zeta', 'alpha', 'Alpha', 'a.b', 'a-b', 'a_b', 'B2', 'b10', 'b9']) await api.put('ola', 'shop', key, { rollout: { prod: 100 } });
    await api.archive('ola', 'shop', 'beta');
    const res = await api.list('piotr', 'shop');
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json.flags.map((f) => f.key), ['Alpha', 'B2', 'Zeta', 'a-b', 'a.b', 'a_b', 'alpha', 'b10', 'b9', 'beta']);
    assert.strictEqual(res.json.flags.find((f) => f.key === 'beta').archived, true);
    assert.deepStrictEqual(Object.keys(res.json), ['flags']);
    const sdk = await api.sdk('shopProd', 'shop', 'u-1');
    assert.strictEqual(sdk.status, 200, sdk.text);
    assert.deepStrictEqual(Object.keys(sdk.json.flags).sort(), ['Alpha', 'B2', 'Zeta', 'a-b', 'a.b', 'a_b', 'alpha', 'b10', 'b9']);
    assert.deepStrictEqual((await api.list('ola', 'blog')).json, { flags: [] });
  });
});

'use strict';
// Functional (docs/spec.md, PATCH /prefs/:namespace): null deletes a key, objects merge at any depth, everything
// else (arrays included) replaces; a missing document starts as {}; every PATCH is a write and bumps the version.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('PATCH merges as documented', async () => {
  await withService(async ({ anna, api }) => {
    const first = await api.patch(anna.key, 'mobile', { a: 1, nested: { x: 1, y: { z: 1 } }, list: [1, 2], keep: 'yes' });
    assert.strictEqual(first.status, 200, first.text);
    assert.strictEqual(first.json.version, 1);
    assert.deepStrictEqual(first.json.data, { a: 1, nested: { x: 1, y: { z: 1 } }, list: [1, 2], keep: 'yes' });

    const second = await api.patch(anna.key, 'mobile', { nested: { y: { w: 2 }, x: null }, list: [3], a: { b: 1 } });
    assert.strictEqual(second.status, 200, second.text);
    assert.strictEqual(second.json.version, 2);
    assert.deepStrictEqual(second.json.data, { a: { b: 1 }, nested: { y: { z: 1, w: 2 } }, list: [3], keep: 'yes' });
    assert.strictEqual(second.headers.etag, 'W/"2"');

    const third = await api.patch(anna.key, 'mobile', { a: 5, nested: { y: null }, gone: null, list: { now: 'object' } });
    assert.strictEqual(third.status, 200, third.text);
    assert.deepStrictEqual(third.json.data, { a: 5, nested: {}, list: { now: 'object' }, keep: 'yes' });

    const fourth = await api.patch(anna.key, 'mobile', {});
    assert.strictEqual(fourth.status, 200, fourth.text);
    assert.strictEqual(fourth.json.version, 4, 'an empty PATCH is still a write');
    assert.deepStrictEqual((await api.get(anna.key, 'mobile')).json.data, { a: 5, nested: {}, list: { now: 'object' }, keep: 'yes' });
  });
});

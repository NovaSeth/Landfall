'use strict';
// Functional (docs/spec.md, DELETE /sites/:site): deleting a site removes it, its deploys and every file kept for
// them; its URL answers 404 and the name is free again.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { withService, filesUnder, eventually } = require('./_svc.js');
const { tgz } = require('./_tar.js');

test('a deleted site is gone, files and all', async () => {
  await withService(async ({ anna, jan, api, root }) => {
    const marker = `MARK-${crypto.randomBytes(8).toString('hex')}`;
    await api.createSite(anna.key, 'alpha');
    await api.createSite(anna.key, 'keep-me');
    assert.strictEqual((await api.deploy(anna.key, 'alpha', tgz([{ name: 'index.html', data: `${marker} one` }, { name: 'a/b.txt', data: marker }]))).status, 201);
    assert.strictEqual((await api.deploy(anna.key, 'alpha', tgz([{ name: 'index.html', data: `${marker} two` }]))).status, 201);
    assert.strictEqual((await api.deploy(anna.key, 'keep-me', tgz([{ name: 'index.html', data: 'kept' }]))).status, 201);

    const removed = await api.remove(anna.key, 'alpha');
    assert.strictEqual(removed.status, 204);
    assert.strictEqual(removed.text, '');
    assert.strictEqual((await api.get('alpha', '')).status, 404);
    assert.strictEqual((await api.get('alpha', 'a/b.txt')).status, 404);
    assert.strictEqual((await api.deploys(anna.key, 'alpha')).status, 404);
    assert.strictEqual((await api.remove(anna.key, 'alpha')).status, 404);
    const left = () => filesUnder(root).filter(({ file }) => fs.readFileSync(file).includes(marker));
    await eventually(() => left().length === 0);
    assert.deepStrictEqual(left().map((f) => f.file), [], 'files of the deleted site are still on disk');

    assert.strictEqual((await api.get('keep-me', '')).text, 'kept', 'other sites are untouched');
    const again = await api.createSite(jan.key, 'alpha');
    assert.strictEqual(again.status, 201, 'the name is free again');
    assert.strictEqual((await api.get('alpha', '')).status, 404, 'the new site starts without a deploy');
    const list = await api.deploys(jan.key, 'alpha');
    assert.deepStrictEqual(list.json.deploys, []);
  });
});

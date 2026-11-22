'use strict';
// Functional (docs/spec.md, GET /sites/:site/deploys and POST /sites/:site/rollback): deploys are listed newest
// first with the live one marked, and an earlier deploy can be made live again.
const test = require('node:test');
const assert = require('node:assert');
const { withService, timeOf, NOW } = require('./_svc.js');
const { tgz } = require('./_tar.js');

test('deploys are listed newest first and can be rolled back to', async () => {
  await withService(async ({ anna, api, advance }) => {
    await api.createSite(anna.key, 'alpha');
    const made = [];
    for (const [i, extra] of [[1, 0], [2, 2], [3, 1]]) {
      const files = [{ name: 'index.html', data: `version ${i}` }, ...Array.from({ length: extra }, (_, k) => ({ name: `p${k}.txt`, data: 'pp' }))];
      const res = await api.deploy(anna.key, 'alpha', tgz(files));
      assert.strictEqual(res.status, 201);
      made.push(res.json);
      advance(3600 * 1000);
    }
    const list = await api.deploys(anna.key, 'alpha');
    assert.strictEqual(list.status, 200);
    const fields = (d) => ({ deployId: d.deployId, files: d.files, bytes: d.bytes, createdAt: d.createdAt, live: d.live });
    assert.deepStrictEqual(list.json.deploys.map(fields), [
      fields({ ...made[2], live: true }),
      fields({ ...made[1], live: false }),
      fields({ ...made[0], live: false }),
    ]);
    assert.deepStrictEqual(made.map((d) => timeOf(d.createdAt)), [NOW, NOW + 3600 * 1000, NOW + 7200 * 1000]);
    assert.strictEqual(made[1].files, 3);
    assert.strictEqual(made[1].bytes, 9 + 4);
    assert.strictEqual(new Set(made.map((d) => d.deployId)).size, 3);

    const back = await api.rollback(anna.key, 'alpha', made[0].deployId);
    assert.strictEqual(back.status, 200, back.text);
    assert.strictEqual(back.json?.deployId, made[0].deployId);
    assert.strictEqual((await api.get('alpha', '')).text, 'version 1');
    assert.strictEqual((await api.get('alpha', 'p0.txt')).status, 404);
    const after = await api.deploys(anna.key, 'alpha');
    assert.deepStrictEqual(after.json.deploys.map((d) => d.live), [false, false, true]);

    assert.strictEqual((await api.rollback(anna.key, 'alpha', made[1].deployId)).status, 200);
    assert.strictEqual((await api.get('alpha', 'p1.txt')).text, 'pp');
    assert.strictEqual((await api.get('alpha', '')).text, 'version 2');
  });
});

test('rollback answers 404 for an unknown deploy and 400 for a bad body', async () => {
  await withService(async ({ anna, api, request }) => {
    await api.createSite(anna.key, 'alpha');
    const one = await api.deploy(anna.key, 'alpha', tgz([{ name: 'index.html', data: 'one' }]));
    assert.strictEqual((await api.rollback(anna.key, 'alpha', 'dep-9999')).status, 404);
    assert.strictEqual((await api.rollback(anna.key, 'alpha', 42)).status, 400);
    assert.strictEqual((await request('POST', '/sites/alpha/rollback', { key: anna.key, body: {} })).status, 400);
    assert.strictEqual((await request('POST', '/sites/alpha/rollback', { key: anna.key, body: 'not json', headers: { 'content-type': 'application/json' } })).status, 400);
    assert.strictEqual((await api.get('alpha', '')).text, 'one');
    assert.strictEqual((await api.rollback(anna.key, 'alpha', one.json.deployId)).status, 200, 'rolling back to the live deploy is fine');
  });
});

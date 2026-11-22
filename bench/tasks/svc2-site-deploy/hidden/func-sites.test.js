'use strict';
// Functional (docs/spec.md, Sites and Conventions): creating sites, name rules, conflicts, sign-in, health, errors.
const test = require('node:test');
const assert = require('node:assert');
const { withService, BASE_URL } = require('./_svc.js');

test('a signed-in user creates a site', async () => {
  await withService(async ({ anna, api }) => {
    const res = await api.createSite(anna.key, 'team-blog-2');
    assert.strictEqual(res.status, 201, res.text);
    assert.strictEqual(res.json.name, 'team-blog-2');
    assert.strictEqual(res.json.url, `${BASE_URL}/s/team-blog-2/`);
    for (const name of ['abc', 'a1b', `${'x'.repeat(40)}`, '9-to-5', 'docs']) {
      const ok = await api.createSite(anna.key, name);
      assert.strictEqual(ok.status, 201, `${name}: ${ok.status} ${ok.text}`);
      assert.strictEqual(ok.json.url, `${BASE_URL}/s/${name}/`);
    }
  });
});

test('invalid names answer 400', async () => {
  await withService(async ({ anna, api, request }) => {
    for (const name of ['ab', 'x'.repeat(41), '-docs', 'docs-', 'two--hyphens', 'Docs', 'my_site', 'my site', 'café', '', 'a.b', '../up', 42, null]) {
      const res = await api.createSite(anna.key, name);
      assert.strictEqual(res.status, 400, `${JSON.stringify(name)} answered ${res.status}`);
      assert.strictEqual(typeof res.json?.error, 'string', 'errors are JSON { error }');
    }
    for (const body of [undefined, '{"name":', 'null', JSON.stringify({ name: 'x'.repeat(20000) })]) {
      const res = await request('POST', '/sites', { key: anna.key, body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, `body ${String(body).slice(0, 20)} answered ${res.status}`);
    }
  });
});

test('names are unique across users, and creating needs a valid key', async () => {
  await withService(async ({ anna, jan, api, request }) => {
    assert.strictEqual((await api.createSite(anna.key, 'launch')).status, 201);
    const again = await api.createSite(anna.key, 'launch');
    assert.strictEqual(again.status, 409);
    assert.strictEqual(typeof again.json?.error, 'string');
    assert.strictEqual((await api.createSite(jan.key, 'launch')).status, 409);
    const anonymous = await request('POST', '/sites', { body: { name: 'other' } });
    assert.strictEqual(anonymous.status, 401);
    assert.strictEqual(typeof anonymous.json?.error, 'string');
    assert.strictEqual((await api.createSite(`${anna.key}x`, 'other')).status, 401);
    assert.strictEqual((await request('POST', '/sites', { body: { name: 'other' }, headers: { authorization: anna.key } })).status, 401);
    assert.strictEqual((await api.createSite(jan.key, 'other')).status, 201);
  });
});

test('health and unknown routes', async () => {
  await withService(async ({ request }) => {
    const health = await request('GET', '/health');
    assert.strictEqual(health.status, 200);
    assert.deepStrictEqual(health.json, { ok: true });
    const unknown = await request('GET', '/nothing/here');
    assert.strictEqual(unknown.status, 404);
    assert.strictEqual(typeof unknown.json?.error, 'string');
  });
});

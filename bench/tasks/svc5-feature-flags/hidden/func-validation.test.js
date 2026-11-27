'use strict';
// Functional: 400 BAD_KEY for keys of the wrong form, 400 BAD_FLAG for fields that break the rules, in that order;
// nothing is written.
const test = require('node:test');
const assert = require('node:assert');
const { withService, err } = require('./_svc.js');

test('bad keys answer 400 BAD_KEY, before the body is looked at', async () => {
  await withService(async ({ api }) => {
    for (const key of ['1abc', '_x', '-x', 'a b', 'a/b', `a${'b'.repeat(64)}`, 'ąbc', 'a:b']) {
      assert.deepStrictEqual(err(await api.put('ola', 'shop', key, {})), [400, 'BAD_KEY'], key);
      assert.deepStrictEqual(err(await api.put('ola', 'shop', key, { enabled: 'yes' })), [400, 'BAD_KEY'], key);
    }
    assert.strictEqual((await api.put('ola', 'shop', `a${'b'.repeat(63)}`, {})).status, 200);
    assert.strictEqual((await api.put('ola', 'shop', 'Z', {})).status, 200);
    assert.strictEqual((await api.put('ola', 'shop', 'a_b.c-d9', {})).status, 200);
  });
});

test('bad fields answer 400 BAD_FLAG', async () => {
  await withService(async ({ api, req, t }) => {
    const bad = [
      { description: 7 },
      { description: 'x'.repeat(501) },
      { enabled: 'true' },
      { enabled: 1 },
      { rollout: { prod: 101 } },
      { rollout: { prod: -1 } },
      { rollout: { prod: 12.5 } },
      { rollout: { prod: '50' } },
      { rollout: { qa: 10 } },
      { rollout: [10] },
      { rollout: { prod: null } },
      { overrides: { 'u-1': true } },
      { overrides: { 'u-1': 'ON' } },
      { overrides: { '': 'on' } },
      { overrides: { ['u'.repeat(257)]: 'on' } },
      { overrides: Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`u-${i}`, 'on'])) },
      { overrides: 'u-1' },
      { meta: [] },
      { meta: 'x' },
      { meta: null },
      { meta: { blob: 'x'.repeat(2100) } },
    ];
    for (const body of bad) assert.deepStrictEqual(err(await api.put('ola', 'shop', 'f', body)), [400, 'BAD_FLAG'], JSON.stringify(body).slice(0, 80));
    assert.deepStrictEqual(err(await req('PUT', '/projects/shop/flags/f', { token: t.ola, raw: '{oops' })), [400, 'BAD_FLAG']);
    assert.deepStrictEqual(err(await req('PUT', '/projects/shop/flags/f', { token: t.ola })), [400, 'BAD_FLAG']);
    assert.deepStrictEqual(err(await api.put('ola', 'shop', 'f', [1])), [400, 'BAD_FLAG']);
    assert.deepStrictEqual(err(await api.get('ola', 'shop', 'f')), [404, 'NO_SUCH_FLAG']);
    // the limits themselves are allowed
    const ok = await api.put('ola', 'shop', 'f', { description: 'x'.repeat(500), rollout: { prod: 0, staging: 100 }, overrides: Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`u-${i}`, i % 2 ? 'on' : 'off'])) });
    assert.strictEqual(ok.status, 200, ok.text);
  });
});

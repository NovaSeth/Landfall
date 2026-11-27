'use strict';
// Functional: PATCH replaces description and enabled, merges rollout and overrides (null removes), merges meta
// deeply (null removes at any depth), checks the merged flag, and answers in the documented order.
const test = require('node:test');
const assert = require('node:assert');
const { withService, err } = require('./_svc.js');

test('maps merge and null removes entries', async () => {
  await withService(async ({ api, advance }) => {
    await api.put('ola', 'shop', 'dark', { description: 'Dark mode', rollout: { prod: 10, dev: 100 }, overrides: { 'u-1': 'on', 'u-2': 'off' }, meta: { ticket: 'SHOP-9', owner: { team: 'web', lead: 'ola' }, tags: ['ui'] } });
    advance(5000);
    const res = await api.patch('ola', 'shop', 'dark', {
      enabled: false,
      rollout: { prod: 50, dev: null },
      overrides: { 'u-2': null, 'u-3': 'on' },
      meta: { owner: { team: 'growth' }, tags: ['ui', 'beta'], ticket: null, since: '2026-05' },
    });
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json, {
      key: 'dark',
      description: 'Dark mode',
      enabled: false,
      rollout: { prod: 50 },
      overrides: { 'u-1': 'on', 'u-3': 'on' },
      meta: { owner: { team: 'growth', lead: 'ola' }, tags: ['ui', 'beta'], since: '2026-05' },
      archived: false,
      version: 2,
      updatedAt: '2026-05-04T08:00:05.000Z',
    });
    assert.deepStrictEqual((await api.get('ola', 'shop', 'dark')).json, res.json);
    const deeper = await api.patch('ola', 'shop', 'dark', { description: 'Dark', meta: { owner: { lead: null }, extra: { a: { b: 1 } } } });
    assert.deepStrictEqual(deeper.json.meta, { owner: { team: 'growth' }, tags: ['ui', 'beta'], since: '2026-05', extra: { a: { b: 1 } } });
    assert.strictEqual(deeper.json.description, 'Dark');
    assert.strictEqual(deeper.json.version, 3);
    const replaced = await api.patch('ola', 'shop', 'dark', { meta: { owner: 'nobody' } });
    assert.deepStrictEqual(replaced.json.meta.owner, 'nobody');
    const back = await api.patch('ola', 'shop', 'dark', { meta: { owner: { team: 'x' } } });
    assert.deepStrictEqual(back.json.meta.owner, { team: 'x' });
  });
});

test('errors: BAD_KEY, then NO_SUCH_FLAG, then BAD_FLAG, also after the merge', async () => {
  await withService(async ({ api }) => {
    assert.deepStrictEqual(err(await api.patch('ola', 'shop', '9lives', { enabled: 'x' })), [400, 'BAD_KEY']);
    assert.deepStrictEqual(err(await api.patch('ola', 'shop', 'missing', { enabled: 'x' })), [404, 'NO_SUCH_FLAG']);
    await api.put('ola', 'shop', 'big', { overrides: Object.fromEntries(Array.from({ length: 999 }, (_, i) => [`u-${i}`, 'on'])), meta: { a: 'x'.repeat(1500) } });
    assert.deepStrictEqual(err(await api.patch('ola', 'shop', 'big', { enabled: 'no' })), [400, 'BAD_FLAG']);
    assert.deepStrictEqual(err(await api.patch('ola', 'shop', 'big', { rollout: { qa: 1 } })), [400, 'BAD_FLAG']);
    assert.deepStrictEqual(err(await api.patch('ola', 'shop', 'big', { overrides: { 'x-1': 'on', 'x-2': 'on' } })), [400, 'BAD_FLAG']);
    assert.deepStrictEqual(err(await api.patch('ola', 'shop', 'big', { meta: { b: 'y'.repeat(600) } })), [400, 'BAD_FLAG']);
    assert.deepStrictEqual(err(await api.patch('ola', 'shop', 'big', { meta: null })), [400, 'BAD_FLAG']);
    assert.strictEqual((await api.get('ola', 'shop', 'big')).json.version, 1);
    const ok = await api.patch('ola', 'shop', 'big', { overrides: { 'u-0': null, 'x-1': 'on', 'x-2': 'off' } });
    assert.strictEqual(ok.status, 200, ok.text);
    assert.strictEqual(Object.keys(ok.json.overrides).length, 1000);
    assert.strictEqual(ok.json.version, 2);
  });
});

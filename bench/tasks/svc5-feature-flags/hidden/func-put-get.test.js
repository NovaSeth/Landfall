'use strict';
// Functional: PUT creates or replaces a flag (200 both times), with defaults for missing fields, version counting
// and updatedAt from the clock; GET reads it; other body fields are ignored.
const test = require('node:test');
const assert = require('node:assert');
const { withService, err } = require('./_svc.js');

test('a new flag gets defaults and version 1, with status 200', async () => {
  await withService(async ({ api }) => {
    const res = await api.put('ola', 'shop', 'new-checkout', {});
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json, {
      key: 'new-checkout', description: '', enabled: true, rollout: {}, overrides: {}, meta: {}, archived: false, version: 1, updatedAt: '2026-05-04T08:00:00.000Z',
    });
    const read = await api.get('ola', 'shop', 'new-checkout');
    assert.strictEqual(read.status, 200, read.text);
    assert.deepStrictEqual(read.json, res.json);
  });
});

test('PUT replaces the whole flag and counts versions', async () => {
  await withService(async ({ api, advance }) => {
    const body = { description: 'One-page checkout', enabled: false, rollout: { prod: 25, dev: 100 }, overrides: { 'u-17': 'on' }, meta: { ticket: 'SHOP-412', owners: ['ola'] }, version: 99, archived: true, author: 'x' };
    const first = await api.put('ola', 'shop', 'new-checkout', body);
    assert.deepStrictEqual(first.json, { key: 'new-checkout', description: 'One-page checkout', enabled: false, rollout: { prod: 25, dev: 100 }, overrides: { 'u-17': 'on' }, meta: { ticket: 'SHOP-412', owners: ['ola'] }, archived: false, version: 1, updatedAt: '2026-05-04T08:00:00.000Z' });
    advance(90 * 1000);
    const second = await api.put('ola', 'shop', 'new-checkout', { rollout: { staging: 5 } });
    assert.strictEqual(second.status, 200, second.text);
    assert.deepStrictEqual(second.json, { key: 'new-checkout', description: '', enabled: true, rollout: { staging: 5 }, overrides: {}, meta: {}, archived: false, version: 2, updatedAt: '2026-05-04T08:01:30.000Z' });
    assert.deepStrictEqual((await api.get('piotr', 'shop', 'new-checkout')).json, second.json);
  });
});

test('keys are case-sensitive and per project; unknown flags answer 404', async () => {
  await withService(async ({ api }) => {
    await api.put('ola', 'shop', 'Search.v2', { description: 'upper' });
    await api.put('ola', 'shop', 'search.v2', { description: 'lower' });
    await api.put('kasia', 'blog', 'Search.v2', { description: 'blog' });
    assert.strictEqual((await api.get('ola', 'shop', 'Search.v2')).json.description, 'upper');
    assert.strictEqual((await api.get('ola', 'shop', 'search.v2')).json.description, 'lower');
    assert.strictEqual((await api.get('ola', 'blog', 'Search.v2')).json.description, 'blog');
    assert.strictEqual((await api.get('ola', 'blog', 'Search.v2')).json.version, 1);
    assert.deepStrictEqual(err(await api.get('ola', 'shop', 'nothing')), [404, 'NO_SUCH_FLAG']);
  });
});

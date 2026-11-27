'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./_helpers.js');

const RULES = '/greenhouses/north/rules';

test('a grower creates, reads, changes and deletes a threshold rule', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const created = await app.call('POST', RULES, { key: app.accounts.mia, body: { name: 'Too hot', metric: 'temp', op: '>', value: 30 } });
  assert.strictEqual(created.status, 201);
  assert.match(created.json.id, /^rule_[0-9a-f]{16}$/);
  assert.deepStrictEqual({ ...created.json, id: 'x' }, {
    id: 'x', greenhouse: 'north', name: 'Too hot', metric: 'temp', op: '>', value: 30, createdBy: 'u-mia', createdAt: '2026-07-14T12:00:00.000Z', updatedAt: '2026-07-14T12:00:00.000Z',
  });
  const one = `${RULES}/${created.json.id}`;
  assert.deepStrictEqual((await app.call('GET', one, { key: app.accounts.mia })).json, created.json);
  app.clock.advance(1000);
  const changed = await app.call('PATCH', one, { key: app.accounts.mia, body: { value: 32 } });
  assert.strictEqual(changed.json.value, 32);
  assert.strictEqual(changed.json.updatedAt, '2026-07-14T12:00:01.000Z');
  assert.deepStrictEqual((await app.call('GET', RULES, { key: app.accounts.mia })).json.rules, [changed.json]);
  assert.strictEqual((await app.call('DELETE', one, { key: app.accounts.mia })).status, 204);
  assert.strictEqual((await app.call('GET', one, { key: app.accounts.mia })).status, 404);
});

test('rules of another greenhouse are not found', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const created = await app.call('POST', RULES, { key: app.accounts.mia, body: { name: 'Dry', metric: 'soil', op: '<', value: 20 } });
  assert.strictEqual((await app.call('GET', RULES, { key: app.accounts.ada })).status, 404);
  assert.strictEqual((await app.call('GET', `/greenhouses/south/rules/${created.json.id}`, { key: app.accounts.ada })).status, 404);
  assert.strictEqual((await app.call('PATCH', `${RULES}/${created.json.id}`, { key: app.accounts.ada, body: { value: 1 } })).status, 404);
  assert.strictEqual((await app.call('POST', RULES, { key: app.accounts.north, body: { name: 'x', metric: 'temp', op: '>', value: 1 } })).status, 403);
});

test('rule input is validated', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const bad = [{}, { name: '', metric: 'temp', op: '>', value: 1 }, { name: 'x', metric: 'pressure', op: '>', value: 1 }, { name: 'x', metric: 'temp', op: '=>', value: 1 }, { name: 'x', metric: 'temp', op: '>', value: '1' }, { name: 'x', metric: 'temp', op: '>', value: 1, owner: 'u-ada' }];
  for (const body of bad) {
    const res = await app.call('POST', RULES, { key: app.accounts.mia, body });
    assert.strictEqual(res.status, 400, JSON.stringify(body));
    assert.strictEqual(res.json.error.code, 'invalid_input');
    assert.strictEqual(typeof res.json.error.details.field, 'string');
  }
});

test('a greenhouse has at most 50 rules', async (t) => {
  const app = await startApp();
  t.after(app.close);
  for (let i = 0; i < 50; i += 1) {
    assert.strictEqual((await app.call('POST', RULES, { key: app.accounts.mia, body: { name: `r${i}`, metric: 'co2', op: '>', value: i } })).status, 201);
  }
  const over = await app.call('POST', RULES, { key: app.accounts.mia, body: { name: 'one more', metric: 'co2', op: '>', value: 1 } });
  assert.strictEqual(over.status, 409);
});

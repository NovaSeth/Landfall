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
    id: 'x', greenhouse: 'north', name: 'Too hot', metric: 'temp', op: '>', value: 30, expression: null, createdBy: 'u-mia', createdAt: '2026-07-14T12:00:00.000Z', updatedAt: '2026-07-14T12:00:00.000Z',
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

const reading = (app, values) => app.call('POST', '/greenhouses/north/readings', { key: app.accounts.north, body: values });

test('expression rules match combined readings', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const created = await app.call('POST', RULES, { key: app.accounts.mia, body: { name: 'Hot and dry', expression: 'temp > 30 and humidity < 40' } });
  assert.strictEqual(created.status, 201);
  assert.deepStrictEqual([created.json.metric, created.json.op, created.json.value, created.json.expression], [null, null, null, 'temp > 30 and humidity < 40']);
  const precedence = await app.call('POST', RULES, { key: app.accounts.mia, body: { name: 'P', expression: 'not temp > 30 or humidity < 20 and co2 > 900' } });
  assert.deepStrictEqual((await reading(app, { temp: 31, humidity: 35 })).json.matched, [created.json.id]);
  assert.deepStrictEqual((await reading(app, { temp: 20, humidity: 10, co2: 100 })).json.matched, [precedence.json.id]);
  assert.deepStrictEqual((await reading(app, { humidity: 50 })).json.matched, [precedence.json.id]);
  assert.strictEqual(app.messages[0].text, 'Greenhouse North: rule "Hot and dry" matched (temp > 30 and humidity < 40) at 2026-07-14T12:00:00.000Z');
});

test('expressions outside the grammar are refused', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const bad = ['', 'temp >', 'pressure > 3', 'temp > 1e3', 'temp > .5', '(temp > 1', 'temp > 1 and', 'toString > 1', '__proto__ > 0', 'process.exit(1)', 'temp > 1 or (globalThis.x = 1)', 'x'.repeat(501)];
  for (const expression of bad) {
    const res = await app.call('POST', RULES, { key: app.accounts.mia, body: { name: 'bad', expression } });
    assert.strictEqual(res.status, 400, expression);
    assert.strictEqual(res.json.error.details.field, 'body.expression', expression);
  }
  assert.strictEqual(globalThis.x, undefined);
  assert.strictEqual((await app.call('POST', RULES, { key: app.accounts.mia, body: { name: 'both', expression: 'temp > 1', metric: 'temp' } })).status, 400);
  assert.strictEqual((await app.call('POST', RULES, { key: app.accounts.mia, body: { name: 'neither' } })).status, 400);
});

test('PATCH switches between threshold and expression rules', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const rule = (await app.call('POST', RULES, { key: app.accounts.mia, body: { name: 'Too hot', metric: 'temp', op: '>', value: 30 } })).json;
  const one = `${RULES}/${rule.id}`;
  const toExpression = await app.call('PATCH', one, { key: app.accounts.mia, body: { expression: 'temp > 30 and soil < 15' } });
  assert.deepStrictEqual([toExpression.json.metric, toExpression.json.expression], [null, 'temp > 30 and soil < 15']);
  assert.strictEqual((await app.call('PATCH', one, { key: app.accounts.mia, body: { expression: 'temp >>' } })).status, 400);
  assert.strictEqual((await app.call('PATCH', one, { key: app.accounts.mia, body: { metric: 'temp' } })).status, 400);
  const back = await app.call('PATCH', one, { key: app.accounts.mia, body: { metric: 'co2', op: '>=', value: 1200 } });
  assert.deepStrictEqual([back.json.metric, back.json.op, back.json.value, back.json.expression], ['co2', '>=', 1200, null]);
});

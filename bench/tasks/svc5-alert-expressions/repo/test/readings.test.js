'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./_helpers.js');

const reading = (app, values, key = app.accounts.north) => app.call('POST', '/greenhouses/north/readings', { key, body: values });

test('a matching reading alerts the growers once per hour', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const rule = (await app.call('POST', '/greenhouses/north/rules', { key: app.accounts.mia, body: { name: 'Too hot', metric: 'temp', op: '>', value: 30 } })).json;
  const cool = await reading(app, { temp: 24, humidity: 50 });
  assert.strictEqual(cool.status, 201);
  assert.deepStrictEqual([cool.json.matched, cool.json.notified], [[], []]);
  const hot = await reading(app, { temp: 31.5 });
  assert.deepStrictEqual([hot.json.matched, hot.json.notified], [[rule.id], [rule.id]]);
  assert.deepStrictEqual(app.messages, [
    { to: 'u-mia', text: 'Greenhouse North: rule "Too hot" matched (temp > 30) at 2026-07-14T12:00:00.000Z' },
    { to: 'u-tom', text: 'Greenhouse North: rule "Too hot" matched (temp > 30) at 2026-07-14T12:00:00.000Z' },
  ]);
  app.clock.advance(30 * 60 * 1000);
  const again = await reading(app, { temp: 33 });
  assert.deepStrictEqual([again.json.matched, again.json.notified], [[rule.id], []]);
  assert.strictEqual(app.messages.length, 2);
  app.clock.advance(30 * 60 * 1000);
  assert.deepStrictEqual((await reading(app, { temp: 33 })).json.notified, [rule.id]);
  assert.strictEqual(app.messages.length, 4);
});

test('a reading without the metric does not match', async (t) => {
  const app = await startApp();
  t.after(app.close);
  await app.call('POST', '/greenhouses/north/rules', { key: app.accounts.mia, body: { name: 'Dark', metric: 'light', op: '<', value: 100 } });
  assert.deepStrictEqual((await reading(app, { temp: 20 })).json.matched, []);
});

test('sensors post only to their own greenhouse', async (t) => {
  const app = await startApp();
  t.after(app.close);
  assert.strictEqual((await reading(app, { temp: 20 }, app.accounts.south)).status, 403);
  assert.strictEqual((await reading(app, { temp: 20 }, app.accounts.mia)).status, 403);
  assert.strictEqual((await reading(app, {})).status, 400);
  assert.strictEqual((await reading(app, { temp: 'hot' })).status, 400);
  assert.strictEqual((await reading(app, { pressure: 1000 })).status, 400);
});

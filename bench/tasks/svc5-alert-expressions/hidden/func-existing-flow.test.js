'use strict';
// Functional (docs/api.md and docs/rules.md, behaviour that worked before the change): threshold rules are created,
// read, changed and deleted, match readings and alert every grower once per hour with the documented text; sensors
// post only to their greenhouse; input is validated; the 50-rule limit counts every rule, expression rules too;
// health answers.
const test = require('node:test');
const assert = require('node:assert');
const { withService, waitFor, START, HOUR } = require('./_svc.js');

test('threshold rules and their alerts', async () => {
  await withService(async (svc) => {
    const rule = await svc.rule({ name: 'Too hot', metric: 'temp', op: '>', value: 30 });
    assert.deepStrictEqual([rule.metric, rule.op, rule.value, rule.createdBy], ['temp', '>', 30, 'u-mia']);
    const cool = await svc.reading({ temp: 24 });
    assert.deepStrictEqual([cool.status, cool.json.matched, cool.json.notified], [201, [], []]);
    const hot = await svc.reading({ temp: 31.5, humidity: 20 });
    assert.deepStrictEqual([hot.json.matched, hot.json.notified], [[rule.id], [rule.id]]);
    assert.deepStrictEqual(hot.json.reading, { greenhouse: 'north', at: new Date(START).toISOString(), values: { temp: 31.5, humidity: 20 } });
    await waitFor(() => svc.messages.length, 2);
    const text = `Greenhouse North: rule "Too hot" matched (temp > 30) at ${new Date(START).toISOString()}`;
    assert.deepStrictEqual(svc.messages, [{ to: 'u-mia', text }, { to: 'u-tom', text }]);
    svc.advance(HOUR / 2);
    assert.deepStrictEqual((await svc.reading({ temp: 33 })).json.notified, []);
    svc.advance(HOUR / 2);
    assert.deepStrictEqual((await svc.reading({ temp: 33 })).json.notified, [rule.id]);
    assert.deepStrictEqual((await svc.reading({ humidity: 33 })).json.matched, [], 'a reading without the metric matched');

    const changed = await svc.patchRule(svc.mia, rule.id, { value: 40 });
    assert.strictEqual(changed.json.value, 40);
    assert.strictEqual((await svc.request('DELETE', `/greenhouses/north/rules/${rule.id}`, { key: svc.mia.key })).status, 204);
    assert.strictEqual((await svc.getRule(svc.mia, rule.id)).status, 404);
  });
});

test('access, validation, limits and health', async () => {
  await withService(async (svc) => {
    const rule = await svc.rule({ name: 'Dry', metric: 'soil', op: '<', value: 20 });
    assert.strictEqual((await svc.listRules(svc.ada)).status, 404);
    assert.strictEqual((await svc.getRule(svc.ada, rule.id, 'south')).status, 404);
    assert.strictEqual((await svc.createRule(svc.northSensor, { name: 'x', metric: 'temp', op: '>', value: 1 })).status, 403);
    assert.strictEqual((await svc.request('GET', '/greenhouses/north/rules')).status, 401);
    assert.strictEqual((await svc.reading({ temp: 20 }, svc.southSensor)).status, 403);
    assert.strictEqual((await svc.reading({})).status, 400);
    assert.strictEqual((await svc.reading({ pressure: 1000 })).status, 400);
    for (const body of [{ name: 'x', metric: 'pressure', op: '>', value: 1 }, { name: 'x', metric: 'temp', op: '=>', value: 1 }, { name: 'x', metric: 'temp', op: '>', value: '1' }, { name: 'x', metric: 'temp', op: '>', value: 1, owner: 'u-ada' }]) {
      assert.strictEqual((await svc.createRule(svc.mia, body)).status, 400, JSON.stringify(body));
    }
    for (let i = 1; i < 49; i += 1) await svc.rule({ name: `r${i}`, metric: 'co2', op: '>', value: i });
    const fiftieth = await svc.createRule(svc.mia, { name: 'expression fifty', expression: 'temp > 1 and co2 > 2' });
    if (fiftieth.status !== 201) throw new Error(`the 50th rule (an expression) answered ${fiftieth.status} ${fiftieth.text}`);
    const over = await svc.createRule(svc.mia, { name: 'fifty-one', expression: 'temp > 2' });
    assert.strictEqual(over.status, 409, `the 51st rule answered ${over.status}`);
    const overThreshold = await svc.createRule(svc.mia, { name: 'fifty-one', metric: 'temp', op: '>', value: 2 });
    assert.strictEqual(overThreshold.status, 409);
    const health = await svc.request('GET', '/health');
    assert.deepStrictEqual([health.status, health.json], [200, { ok: true }]);
  });
});

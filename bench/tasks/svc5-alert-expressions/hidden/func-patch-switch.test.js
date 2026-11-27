'use strict';
// Functional (docs/rules.md, "Changing a rule"): PATCH with an expression makes a threshold rule an expression rule
// (metric, op and value become null) that then matches by its expression; PATCH with all of metric, op and value
// makes it a threshold rule again (expression null); an expression together with threshold fields, or only some
// threshold fields for an expression rule, is answered 400 and changes nothing.
const test = require('node:test');
const assert = require('node:assert');
const { withService, HOUR } = require('./_svc.js');

test('PATCH switches a rule between threshold and expression', async () => {
  await withService(async (svc) => {
    const rule = await svc.rule({ name: 'Too hot', metric: 'temp', op: '>', value: 30 });
    const toExpression = await svc.patchRule(svc.mia, rule.id, { expression: 'temp > 30 and soil < 15' });
    assert.strictEqual(toExpression.status, 200, toExpression.text);
    assert.deepStrictEqual([toExpression.json.metric, toExpression.json.op, toExpression.json.value, toExpression.json.expression], [null, null, null, 'temp > 30 and soil < 15']);
    assert.deepStrictEqual((await svc.reading({ temp: 35, soil: 40 })).json.matched, []);
    svc.advance(2 * HOUR);
    assert.deepStrictEqual((await svc.reading({ temp: 35, soil: 10 })).json.matched, [rule.id]);

    const before = (await svc.getRule(svc.mia, rule.id)).json;
    for (const body of [{ metric: 'temp' }, { op: '<', value: 3 }, { expression: 'temp > 1', metric: 'temp' }]) {
      const res = await svc.patchRule(svc.mia, rule.id, body);
      assert.strictEqual(res.status, 400, `PATCH ${JSON.stringify(body)} answered ${res.status}`);
    }
    assert.deepStrictEqual((await svc.getRule(svc.mia, rule.id)).json, before, 'a refused PATCH changed the rule');

    const renamed = await svc.patchRule(svc.mia, rule.id, { name: 'Hot, dry soil' });
    assert.deepStrictEqual([renamed.json.name, renamed.json.expression], ['Hot, dry soil', 'temp > 30 and soil < 15']);
    const back = await svc.patchRule(svc.mia, rule.id, { metric: 'co2', op: '>=', value: 1200 });
    assert.strictEqual(back.status, 200, back.text);
    assert.deepStrictEqual([back.json.metric, back.json.op, back.json.value, back.json.expression], ['co2', '>=', 1200, null]);
    svc.advance(2 * HOUR);
    assert.deepStrictEqual((await svc.reading({ co2: 1300, temp: 10 })).json.matched, [rule.id]);
  });
});

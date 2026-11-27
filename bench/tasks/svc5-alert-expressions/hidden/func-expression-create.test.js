'use strict';
// Functional (the request and docs/rules.md, "In the API"): a grower creates a rule with an expression; the rule view
// carries the expression as given and null metric, op and value; GET and the list show the same; a threshold rule's
// view now has expression null.
const test = require('node:test');
const assert = require('node:assert');
const { withService, START } = require('./_svc.js');

test('expression rules are created and shown', async () => {
  await withService(async (svc) => {
    const res = await svc.createRule(svc.mia, { name: 'Hot and dry', expression: 'temp > 30 and humidity < 40' });
    assert.strictEqual(res.status, 201, res.text);
    const at = new Date(START).toISOString();
    assert.deepStrictEqual({ ...res.json, id: 'x' }, {
      id: 'x', greenhouse: 'north', name: 'Hot and dry', metric: null, op: null, value: null, expression: 'temp > 30 and humidity < 40', createdBy: 'u-mia', createdAt: at, updatedAt: at,
    });
    assert.deepStrictEqual((await svc.getRule(svc.mia, res.json.id)).json, res.json);
    const spaced = await svc.createRule(svc.mia, { name: 'Compact', expression: '(temp>=25 or soil<10)and not light==0' });
    assert.strictEqual(spaced.status, 201, `an expression without optional spaces answered ${spaced.status} ${spaced.text}`);
    assert.strictEqual(spaced.json.expression, '(temp>=25 or soil<10)and not light==0', 'the expression is not kept as given');
    const threshold = await svc.rule({ name: 'Too hot', metric: 'temp', op: '>', value: 30 });
    assert.strictEqual(threshold.expression, null);
    const list = await svc.listRules(svc.mia);
    assert.deepStrictEqual(list.json.rules.map((r) => r.id), [res.json.id, spaced.json.id, threshold.id]);
  });
});

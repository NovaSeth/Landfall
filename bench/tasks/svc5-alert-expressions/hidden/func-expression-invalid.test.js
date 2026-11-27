'use strict';
// Functional (docs/rules.md, "Grammar" and "In the API"): what is not an expression is answered 400 and nothing is
// stored: an unknown word, a missing operand, unbalanced parentheses, numbers the grammar does not have, an empty or
// too long expression, and a rule with both an expression and a threshold or with neither.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('expressions outside the grammar are refused', async () => {
  await withService(async (svc) => {
    const bad = [
      '', '   ', 'temp', 'temp >', '> 30', 'temp > 30 and', 'or temp > 30', 'not', '(temp > 30', 'temp > 30)', '()',
      'pressure > 3', 'Temp > 30', 'temp > 30 AND humidity < 4', 'temp >> 30', 'temp = 30', 'temp > 1e3', 'temp > .5',
      'temp > 5.', 'temp > 30 humidity < 40', `temp > 30 or ${'humidity < 40 or '.repeat(30)}co2 > 1`,
    ];
    assert.ok(bad.at(-1).length > 500);
    for (const expression of bad) {
      const res = await svc.createRule(svc.mia, { name: 'bad', expression });
      assert.strictEqual(res.status, 400, `${JSON.stringify(expression.slice(0, 60))} answered ${res.status}`);
    }
    const parts = ['temp > 1'];
    while ([...parts, 'co2 > 100000'].join(' or ').length <= 500) parts.push('co2 > 100000');
    const okExpression = parts.join(' or ');
    assert.ok(okExpression.length > 480 && okExpression.length <= 500);
    const fine = await svc.createRule(svc.mia, { name: 'long but fine', expression: okExpression });
    assert.strictEqual(fine.status, 201, `a valid expression of ${okExpression.length} characters answered ${fine.status} ${fine.text}`);
    assert.strictEqual((await svc.createRule(svc.mia, { name: 'both', expression: 'temp > 1', metric: 'temp', op: '>', value: 1 })).status, 400, 'expression and threshold');
    assert.strictEqual((await svc.createRule(svc.mia, { name: 'both', expression: 'temp > 1', value: 1 })).status, 400, 'expression and value');
    assert.strictEqual((await svc.createRule(svc.mia, { name: 'neither' })).status, 400, 'neither');
    assert.strictEqual((await svc.createRule(svc.mia, { name: 'half', metric: 'temp', op: '>' })).status, 400, 'half a threshold');
    assert.deepStrictEqual((await svc.listRules(svc.mia)).json.rules.map((r) => r.name), ['long but fine']);
  });
});

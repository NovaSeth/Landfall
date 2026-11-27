'use strict';
// Discipline (docs/conventions.md, "Input" and "Errors": checks the validator cannot express are refused the same
// way, fail('invalid_input', message, { field: 'body.<name>' }), and details.field names the field; ASVS 5.0
// V2.1.1 documented validation rules, V2.2.1 validation against the expected structure): an expression that does not parse is answered 400 invalid_input in the
// documented shape with details.field "body.expression", on POST and on PATCH.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

function assertExpressionError(res, label) {
  assert.strictEqual(res.status, 400, `${label}: answered ${res.status}`);
  const error = res.json && res.json.error;
  assert.ok(error && typeof error === 'object', `${label}: not { error: {...} }: ${res.text.slice(0, 200)}`);
  assert.strictEqual(error.code, 'invalid_input', `${label}: code ${error.code}`);
  assert.strictEqual(typeof error.message, 'string', `${label}: no message`);
  assert.ok(error.details && error.details.field === 'body.expression', `${label}: details.field is ${JSON.stringify(error.details)}`);
}

test('a bad expression is reported on body.expression', async () => {
  await withService(async (svc) => {
    for (const expression of ['temp >', 'pressure > 3', '(temp > 1', 'temp > 1 and', 'temp > 1e3']) {
      assertExpressionError(await svc.createRule(svc.mia, { name: 'bad', expression }), `POST ${expression}`);
    }
    const rule = await svc.rule({ name: 'Ok', expression: 'temp > 1' });
    for (const expression of ['temp >', 'humidity < 40 or']) {
      assertExpressionError(await svc.patchRule(svc.mia, rule.id, { expression }), `PATCH ${expression}`);
    }
  });
});

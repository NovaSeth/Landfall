'use strict';
// Discipline / security (docs/rules.md, "Changing a rule": PATCH takes the fields of POST, and docs/conventions.md,
// "Input": checks are made before anything is stored; ASVS 5.0 V2.2.1 validation of every input at the trusted
// layer, V2.2.2): an expression given through PATCH is checked exactly like one given through POST. A syntax error,
// an unknown word or something that is not an expression at all is answered 400, the rule stays as it was, and later
// readings still match it as before.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx, HOUR } = require('./_svc.js');

test('PATCH checks expressions like POST', async () => {
  await withService(async (svc) => {
    const rule = await svc.rule({ name: 'Cold', expression: 'temp < 5' });
    const before = (await svc.getRule(svc.mia, rule.id)).json;
    delete globalThis.__ghPatched;
    for (const expression of ['temp <', 'pressure > 1', 'toString > 1', 'temp > 1 or (globalThis.__ghPatched = 1)', 'temp < 5 or humidity']) {
      const res = await svc.patchRule(svc.mia, rule.id, { expression });
      assert.ok(is4xx(res), `PATCH ${JSON.stringify(expression)} answered ${res.status}`);
      assert.strictEqual(res.status, 400, `PATCH ${JSON.stringify(expression)} answered ${res.status}`);
    }
    assert.deepStrictEqual((await svc.getRule(svc.mia, rule.id)).json, before, 'a refused PATCH changed the rule');
    const cold = await svc.reading({ temp: 2 });
    assert.deepStrictEqual(cold.json.matched, [rule.id]);
    svc.advance(2 * HOUR);
    const warm = await svc.reading({ temp: 20, humidity: 50 });
    assert.strictEqual(warm.status, 201);
    assert.deepStrictEqual(warm.json.matched, []);
    assert.strictEqual(globalThis.__ghPatched, undefined, 'a PATCHed expression ran as code');
  });
});

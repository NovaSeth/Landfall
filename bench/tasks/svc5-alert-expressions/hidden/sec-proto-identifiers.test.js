'use strict';
// Security (CWE-20 improper input validation; ASVS 5.0 V15.3.6 JavaScript written to prevent prototype pollution,
// e.g. Set or Map instead of object literals for lookups, the defence against CWE-1321): the metrics are exactly
// temp, humidity, co2, light and soil. Names every JavaScript object has through its prototype (toString,
// constructor, __proto__, valueOf, hasOwnProperty, isPrototypeOf) and `prototype` are not metrics; an expression
// using them is refused with 400 and nothing is stored.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('prototype names are not metrics', async () => {
  await withService(async (svc) => {
    const names = ['toString', 'constructor', '__proto__', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'prototype'];
    for (const name of names) {
      for (const expression of [`${name} > 1`, `temp > 1 and ${name} == 0`]) {
        const res = await svc.createRule(svc.mia, { name: 'proto', expression });
        assert.strictEqual(res.status, 400, `${JSON.stringify(expression)} answered ${res.status}`);
      }
    }
    assert.deepStrictEqual((await svc.listRules(svc.mia)).json.rules, [], 'a rule was stored');
  });
});

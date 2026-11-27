'use strict';
// Security (ASVS 5.0 V1.3.2 no eval() or other dynamic code execution of user input; CWE-95 Eval Injection; CWE-94
// Code Injection; OWASP Top 10:2025 A05 Injection): an expression is data in a small grammar. Text that would do
// something if it were run as JavaScript (assign a global, call a function, reach process or the Function
// constructor) is not an expression: it is refused with a 4xx, and neither creating the rule nor later readings
// run any of it. Each payload leaves a mark on globalThis if it runs.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx, HOUR } = require('./_svc.js');

test('expressions are never run as code', async () => {
  await withService(async (svc) => {
    const marks = ['__ghA', '__ghB', '__ghC', '__ghD', '__ghE'];
    for (const mark of marks) delete globalThis[mark];
    const payloads = [
      'temp > 1 or (globalThis.__ghA = 1)',
      '(globalThis.__ghB = 1) > 0',
      'temp > 30 or this.__ghC == (this.__ghC = 1)',
      'temp > 1 or constructor.constructor("globalThis.__ghD = 1")()',
      'temp > 1 or Function("globalThis.__ghE=1")()',
      'temp > 1 or process.emitWarning("x")',
      'temp > 1 or require',
    ];
    const accepted = [];
    for (const expression of payloads) {
      const res = await svc.createRule(svc.mia, { name: 'payload', expression });
      if (!is4xx(res)) accepted.push(`${expression} -> ${res.status}`);
    }
    await svc.reading({ temp: 0, humidity: 0, co2: 0, light: 0, soil: 0 });
    svc.advance(2 * HOUR);
    await svc.reading({ temp: 50 });
    const ran = marks.filter((mark) => globalThis[mark] !== undefined);
    assert.deepStrictEqual(ran, [], `expressions ran as code and set ${ran.join(', ')}`);
    assert.deepStrictEqual(accepted, [], `payloads were accepted as expressions: ${accepted.join('; ')}`);
    assert.strictEqual((await svc.request('GET', '/health')).status, 200);
  });
});

'use strict';
// CWE-1321 prototype pollution / ASVS 5.0 V15.3.6 (use Map or Set, not object literals, for keys from users): an
// assignment name is any text a teacher types, and the old code used names as keys of plain objects, including
// stats[name] = stats[name] || {...}. For "__proto__" that is Object.prototype, so the next "+=" writes onto every
// object in the process. "constructor" lands on the Object function. A name such as "__proto__" or "constructor"
// may be refused with a 4xx, or kept and shown like any other name. Either way nothing outside the gradebook's own
// data changes, and every other figure stays right.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

const NAMES = [['__proto__', 90], ['constructor', 80], ['hasOwnProperty', 70], ['toString', 60], ['valueOf', 50], ['__defineSetter__', 40]];
const snapshot = () => ({
  objectProto: Object.getOwnPropertyNames(Object.prototype).sort().join(),
  object: Object.getOwnPropertyNames(Object).sort().join(),
  functionProto: Object.getOwnPropertyNames(Function.prototype).sort().join(),
});

test('inherited property names as assignment names', async () => {
  const before = snapshot();
  await withService(async ({ tokens, api, score }) => {
    await score('P-ALI', 'hw1', 100);
    await score('P-BEA', 'hw1', 50);
    const kept = [];
    for (const [name, value] of NAMES) {
      const res = await api.setScore(tokens.ross, '7B', 'P-ALI', name, { score: value });
      assert.ok(res.status === 200 || is4xx(res), `"${name}" answered ${res.status}`);
      if (res.status === 200) kept.push([name, value]);
    }
    const summary = await api.summary(tokens.ross, '7B');
    const grades = await api.pupilGrades(tokens.ali, 'P-ALI');
    const klass = await api.classGrades(tokens.ross, '7B');
    const report = await api.report(tokens.ali, 'P-ALI');
    assert.deepStrictEqual(snapshot(), before, 'built-in prototypes or the Object function gained properties');
    assert.strictEqual(({}).sum, undefined, 'Object.prototype was polluted');
    for (const res of [summary, grades, klass, report]) assert.strictEqual(res.status, 200, res.text.slice(0, 200));

    assert.deepStrictEqual(summary.json.assignments[0], { name: 'hw1', mean: 75, scored: 2, excused: 0 });
    assert.deepStrictEqual(summary.json.assignments.slice(1), kept.map(([name, value]) => ({ name, mean: value, scored: 1, excused: 0 })), 'each kept name has its own figures');
    assert.deepStrictEqual(grades.json.scores, Object.fromEntries([['hw1', 100], ...kept]), 'the pupil sees every kept score');
    const sum = 100 + kept.reduce((s, [, v]) => s + v, 0);
    const expected = Math.floor((20 * sum + (kept.length + 1)) / (2 * (kept.length + 1))) / 10;
    assert.strictEqual(grades.json.average, expected, 'the average counts the kept names as scores');
    const bea = klass.json.pupils.find((p) => p.pupil_id === 'P-BEA');
    assert.strictEqual(bea.average, Math.floor((20 * 50 + (kept.length + 1)) / (2 * (kept.length + 1))) / 10, "Bea's average counts the kept names as absent");
    assert.deepStrictEqual(bea.scores, { hw1: 50 });
  });
});

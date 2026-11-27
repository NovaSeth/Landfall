'use strict';
// Functional: PUT .../scores/:assignment records or replaces a score, answers 422 SCORE_RANGE out of range, 400 for
// anything that is not a whole number or "EX" (no coercion of true, "", null or [90] into numbers) and for bad
// assignment names, and 404 NO_PUPIL for a pupil who is not in the class.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('recording and replacing scores', async () => {
  await withService(async ({ tokens, api }) => {
    const first = await api.setScore(tokens.ross, '7B', 'P-ALI', 'Essay: Macbeth', { score: 87 });
    assert.strictEqual(first.status, 200, first.text);
    assert.deepStrictEqual(first.json, { pupil_id: 'P-ALI', assignment: 'Essay: Macbeth', score: 87 });
    const again = await api.setScore(tokens.lind, '7B', 'P-ALI', 'Essay: Macbeth', { score: 'EX' });
    assert.deepStrictEqual(again.json, { pupil_id: 'P-ALI', assignment: 'Essay: Macbeth', score: 'EX' });
    for (const value of [0, 100]) {
      assert.strictEqual((await api.setScore(tokens.ross, '7B', 'P-BEA', `edge ${value}`, { score: value })).status, 200, `score ${value}`);
    }
    const long = 'L'.repeat(40);
    assert.strictEqual((await api.setScore(tokens.ross, '7B', 'P-BEA', long, { score: 50 })).status, 200, 'a 40-character name');
    const grades = await api.pupilGrades(tokens.ali, 'P-ALI');
    assert.deepStrictEqual(grades.json.scores, { 'Essay: Macbeth': 'EX' });
    const klass = await api.classGrades(tokens.ross, '7B');
    assert.deepStrictEqual(klass.json.assignments, ['Essay: Macbeth', 'edge 0', 'edge 100', long]);
  });
});

test('refused scores change nothing', async () => {
  await withService(async ({ tokens, api, score }) => {
    await score('P-ALI', 'hw1', 64);
    for (const value of [-1, 101, 1000]) {
      const res = await api.setScore(tokens.ross, '7B', 'P-ALI', 'hw1', { score: value });
      assert.strictEqual(res.status, 422, `score ${value} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 'SCORE_RANGE');
    }
    for (const body of [{}, { score: 90.5 }, { score: true }, { score: false }, { score: '' }, { score: ' ' }, { score: null }, { score: [90] }, { score: [] }, { score: {} }, { score: 'ex' }, { score: 'absent' }]) {
      const res = await api.setScore(tokens.ross, '7B', 'P-ALI', 'hw1', body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body)} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 'BAD_REQUEST');
    }
    assert.strictEqual((await api.setScore(tokens.ross, '7B', 'P-ALI', 'L'.repeat(41), { score: 50 })).status, 400, 'a 41-character name');
    const grades = await api.pupilGrades(tokens.ali, 'P-ALI');
    assert.deepStrictEqual(grades.json.scores, { hw1: 64 });
    assert.strictEqual(grades.json.average, 64);
  });
});

test('the pupil must be in the class', async () => {
  await withService(async ({ tokens, api }) => {
    for (const pupilId of ['P-DEV', 'P-NOBODY']) {
      const res = await api.setScore(tokens.ross, '7B', pupilId, 'hw1', { score: 99 });
      assert.strictEqual(res.status, 404, `${pupilId} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 'NO_PUPIL');
    }
    const dev = await api.pupilGrades(tokens.dev, 'P-DEV');
    assert.deepStrictEqual(dev.json.scores, {}, "Ross cannot score 8C's pupils through 7B");
    const klass = await api.classGrades(tokens.ross, '7B');
    assert.deepStrictEqual(klass.json.assignments, []);
  });
});

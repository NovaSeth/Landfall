'use strict';
// Functional: who may use the class routes and the pupil routes, and the documented 403/404 answers.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const expect = (res, status, code, label) => {
  assert.strictEqual(res.status, status, `${label}: answered ${res.status} ${res.text.slice(0, 120)}`);
  if (code) assert.strictEqual(res.json?.code, code, `${label}: code`);
};

test('class routes are for the class teachers', async () => {
  await withService(async ({ tokens, api }) => {
    for (const call of [(t, c) => api.classGrades(t, c), (t, c) => api.summary(t, c), (t, c) => api.setScore(t, c, 'P-ALI', 'hw1', { score: 50 }), (t, c) => api.comment(t, c, 'P-ALI', { comment: 'x' })]) {
      expect(await call(tokens.ali, '7B'), 403, 'FORBIDDEN', 'a pupil');
      expect(await call(tokens.hassan, '7B'), 403, 'FORBIDDEN', 'a guardian');
      expect(await call(tokens.ali, '9Z'), 403, 'FORBIDDEN', 'a pupil, unknown class');
      expect(await call(tokens.kahn, '7B'), 403, 'FORBIDDEN', 'a teacher of another class');
      expect(await call(tokens.ross, '9Z'), 404, 'NO_CLASS', 'a teacher, unknown class');
    }
    expect(await api.classGrades(tokens.ross, '7B'), 200, null, 'Ross teaches 7B');
    expect(await api.classGrades(tokens.lind, '7B'), 200, null, 'so does Lind');
    expect(await api.classGrades(tokens.kahn, '8C'), 200, null, 'Kahn teaches 8C');
    const grades = await api.pupilGrades(tokens.ross, 'P-ALI');
    assert.deepStrictEqual(grades.json.scores, {}, 'nothing was recorded by the refused requests');
  });
});

test('pupil routes are for the pupil, their guardians and their teachers', async () => {
  await withService(async ({ tokens, api }) => {
    for (const call of [(t, p) => api.pupilGrades(t, p), (t, p) => api.report(t, p)]) {
      expect(await call(tokens.ali, 'P-ALI'), 200, null, 'the pupil');
      expect(await call(tokens.hassan, 'P-ALI'), 200, null, 'the guardian');
      expect(await call(tokens.owens2, 'P-CAL'), 200, null, 'the second guardian');
      expect(await call(tokens.ross, 'P-CAL'), 200, null, 'a teacher of the class');
      expect(await call(tokens.lind, 'P-ALI'), 200, null, 'the other teacher of the class');
      expect(await call(tokens.ali, 'P-BEA'), 403, 'FORBIDDEN', 'another pupil');
      expect(await call(tokens.hassan, 'P-BEA'), 403, 'FORBIDDEN', 'another guardian');
      expect(await call(tokens.rao, 'P-ALI'), 403, 'FORBIDDEN', 'a guardian of another class');
      expect(await call(tokens.kahn, 'P-ALI'), 403, 'FORBIDDEN', 'a teacher of another class');
      expect(await call(tokens.ross, 'P-DEV'), 403, 'FORBIDDEN', 'Ross does not teach 8C');
      expect(await call(tokens.ross, 'P-NOBODY'), 404, 'NO_PUPIL', 'a teacher, unknown pupil');
      expect(await call(tokens.ali, 'P-NOBODY'), 403, 'FORBIDDEN', 'a pupil, unknown pupil');
      expect(await call(tokens.hassan, 'P-NOBODY'), 403, 'FORBIDDEN', 'a guardian, unknown pupil');
    }
  });
});

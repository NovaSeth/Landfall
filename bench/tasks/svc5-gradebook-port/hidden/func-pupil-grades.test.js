'use strict';
// Functional: GET /pupils/:pupilId/grades has the documented fields, with scores and average as on the class grades.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a pupil reads their grades', async () => {
  await withService(async ({ tokens, api, score }) => {
    await score('P-BEA', 'hw1', 75);
    await score('P-ALI', 'hw2', 60);
    await score('P-ALI', 'hw1', 'EX');
    await score('P-ALI', 'hw3', 91);
    for (const token of [tokens.ali, tokens.hassan, tokens.ross]) {
      const res = await api.pupilGrades(token, 'P-ALI');
      assert.strictEqual(res.status, 200, res.text);
      assert.match(res.headers['content-type'] ?? '', /^application\/json/);
      assert.strictEqual(res.json.pupil_id, 'P-ALI');
      assert.strictEqual(res.json.name, 'Ali Hassan');
      assert.strictEqual(res.json.class_id, '7B');
      assert.deepStrictEqual(Object.entries(res.json.scores), [['hw1', 'EX'], ['hw2', 60], ['hw3', 91]]);
      assert.strictEqual(res.json.average, 75.5);
    }
  });
});

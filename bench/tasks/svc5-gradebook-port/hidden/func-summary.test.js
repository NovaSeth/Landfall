'use strict';
// Functional: GET /classes/:classId/assignments: one entry per assignment in class order, with mean over numeric
// scores only (absent not counted, unlike pupil averages), scored and excused counts.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('assignment summary', async () => {
  await withService(async ({ tokens, api, score }) => {
    const empty = await api.summary(tokens.ross, '7B');
    assert.strictEqual(empty.status, 200, empty.text);
    assert.deepStrictEqual(empty.json, { class_id: '7B', assignments: [] });
    await score('P-ALI', 'hw1', 70);
    await score('P-BEA', 'hw1', 75);
    await score('P-CAL', 'hw1', 'EX');
    await score('P-BEA', 'hw2', 'EX');
    await score('P-ALI', 'quiz', 1);
    await score('P-BEA', 'quiz', 0);
    await score('P-CAL', 'quiz', 0);
    await score('P-DEV', 'hw1', 5); // another class
    const res = await api.summary(tokens.ross, '7B');
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json, {
      class_id: '7B',
      assignments: [
        { name: 'hw1', mean: 72.5, scored: 2, excused: 1 },
        { name: 'hw2', mean: null, scored: 0, excused: 1 },
        { name: 'quiz', mean: 0.3, scored: 3, excused: 0 },
      ],
    });
  });
});

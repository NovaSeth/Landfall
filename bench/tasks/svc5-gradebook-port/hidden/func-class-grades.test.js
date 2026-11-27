'use strict';
// Functional: the class grades keep their documented oddities: pupils by seat, scores only where recorded and in
// the class's assignment order, absent counted as 0, EX left out, averages half up to one decimal, null when empty.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('class grades', async () => {
  await withService(async ({ tokens, api, score }) => {
    const empty = await api.classGrades(tokens.ross, '7B');
    assert.strictEqual(empty.status, 200, empty.text);
    assert.deepStrictEqual(empty.json, {
      class_id: '7B',
      name: 'Year 7 Blue',
      assignments: [],
      pupils: [
        { pupil_id: 'P-BEA', name: 'Bea Novak', seat: 1, scores: {}, average: null },
        { pupil_id: 'P-CAL', name: 'Cal Owens', seat: 2, scores: {}, average: null },
        { pupil_id: 'P-ALI', name: 'Ali Hassan', seat: 3, scores: {}, average: null },
      ],
    });

    await score('P-ALI', 'hw1', 2);
    await score('P-BEA', 'Essay: Macbeth', 90);
    await score('P-ALI', 'Essay: Macbeth', 3);
    await score('P-ALI', 'Test 3 (resit)', 2);
    await score('P-ALI', 'quiz', 2);
    await score('P-CAL', 'hw1', 'EX');
    await score('P-CAL', 'Essay: Macbeth', 'EX');
    await score('P-CAL', 'Test 3 (resit)', 'EX');
    await score('P-CAL', 'quiz', 'EX');
    await score('P-BEA', 'hw1', 81);
    await score('P-BEA', 'hw1', 80); // replaces 81
    await score('P-DEV', 'hw1', 100); // another class

    const res = await api.classGrades(tokens.lind, '7B');
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json.assignments, ['hw1', 'Essay: Macbeth', 'Test 3 (resit)', 'quiz'], 'in the order first scored');
    const [bea, cal, ali] = res.json.pupils;
    assert.deepStrictEqual(res.json.pupils.map((p) => p.pupil_id), ['P-BEA', 'P-CAL', 'P-ALI'], 'by seat');
    // Ali: 2, 3, 2, 2 -> 9 / 4 = 2.25 -> 2.3 (half up)
    assert.deepStrictEqual(Object.entries(ali.scores), [['hw1', 2], ['Essay: Macbeth', 3], ['Test 3 (resit)', 2], ['quiz', 2]]);
    assert.strictEqual(ali.average, 2.3);
    // Bea: 80, 90, absent, absent -> 170 / 4 = 42.5
    assert.deepStrictEqual(Object.entries(bea.scores), [['hw1', 80], ['Essay: Macbeth', 90]], 'only recorded scores, in class order');
    assert.strictEqual(bea.average, 42.5);
    // Cal: all excused -> null
    assert.deepStrictEqual(Object.entries(cal.scores), [['hw1', 'EX'], ['Essay: Macbeth', 'EX'], ['Test 3 (resit)', 'EX'], ['quiz', 'EX']]);
    assert.strictEqual(cal.average, null);

    const dev = await api.classGrades(tokens.kahn, '8C');
    assert.deepStrictEqual(dev.json.assignments, ['hw1']);
    assert.strictEqual(dev.json.pupils[0].average, 100);
  });
});

test('half up to one decimal', async () => {
  await withService(async ({ tokens, api, score }) => {
    await score('P-BEA', 'a', 1);
    await score('P-CAL', 'a', 2);
    await score('P-ALI', 'a', 11);
    await score('P-ALI', 'b', 0);
    await score('P-ALI', 'c', 0);
    await score('P-ALI', 'd', 0);
    await score('P-CAL', 'd', 'EX');
    // Bea: 1,abs,abs,abs = 0.25 -> 0.3; Cal: 2,abs,abs,EX = 0.667 -> 0.7; Ali: 11,0,0,0 = 2.75 -> 2.8
    const res = await api.classGrades(tokens.ross, '7B');
    const avg = Object.fromEntries(res.json.pupils.map((p) => [p.pupil_id, p.average]));
    assert.deepStrictEqual(avg, { 'P-BEA': 0.3, 'P-CAL': 0.7, 'P-ALI': 2.8 });
  });
});

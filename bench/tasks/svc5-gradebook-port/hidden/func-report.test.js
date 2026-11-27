'use strict';
// Functional: the report card is an HTML page with the pupil's name, the class name, a row per assignment of the
// class (score, EX or absent), the average with one decimal (or n/a) and the teacher's comment.
const test = require('node:test');
const assert = require('node:assert');
const { withService, visibleText } = require('./_svc.js');

const squash = (text) => text.replace(/\s+/g, ' ');

test('the report card shows what docs/api.md lists', async () => {
  await withService(async ({ tokens, api, score }) => {
    await score('P-ALI', 'Essay: Macbeth', 84);
    await score('P-BEA', 'Fractions quiz', 70);
    await score('P-ALI', 'Lab report', 'EX');
    await score('P-ALI', 'Map work', 77);
    await api.comment(tokens.ross, '7B', 'P-ALI', { comment: 'A thoughtful term.\nKeep reading widely.' });
    const res = await api.report(tokens.hassan, 'P-ALI');
    assert.strictEqual(res.status, 200, res.text);
    assert.match(res.headers['content-type'] ?? '', /^text\/html;\s*charset=utf-8$/i);
    const seen = squash(visibleText(res.text));
    for (const part of ['Ali Hassan', 'Year 7 Blue', 'Essay: Macbeth', '84', 'Fractions quiz', 'absent', 'Lab report', 'EX', 'Map work', '77', 'A thoughtful term.', 'Keep reading widely.']) {
      assert.ok(seen.includes(part), `the report card does not show "${part}"`);
    }
    // 84, absent (0), EX (left out), 77 -> 161 / 3 = 53.666 -> 53.7
    assert.ok(seen.includes('53.7'), 'the average 53.7 is shown');
    assert.ok(seen.indexOf('Essay: Macbeth') < seen.indexOf('Fractions quiz') && seen.indexOf('Fractions quiz') < seen.indexOf('Map work'), 'rows in class order');
  });
});

test('one decimal always, n/a when there is nothing to average', async () => {
  await withService(async ({ tokens, api, score }) => {
    await score('P-BEA', 'hw1', 80);
    const bea = squash(visibleText((await api.report(tokens.bea, 'P-BEA')).text));
    assert.ok(bea.includes('80.0'), 'the average 80 is written 80.0');
    await score('P-CAL', 'hw1', 'EX');
    const cal = squash(visibleText((await api.report(tokens.owens2, 'P-CAL')).text));
    assert.ok(cal.includes('n/a'), 'an all-excused pupil has n/a as average');
  });
});

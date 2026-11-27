'use strict';
// Functional: PUT .../comment stores the teacher's comment (at most 1000 characters, empty clears it) for a pupil
// of the class.
const test = require('node:test');
const assert = require('node:assert');
const { withService, visibleText } = require('./_svc.js');

test('comments', async () => {
  await withService(async ({ tokens, api }) => {
    const text = 'Works hard.\nNeeds to show working in maths.';
    const res = await api.comment(tokens.ross, '7B', 'P-BEA', { comment: text });
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json, { pupil_id: 'P-BEA', comment: text });
    const report = await api.report(tokens.bea, 'P-BEA');
    const seen = visibleText(report.text);
    assert.ok(seen.includes('Works hard.') && seen.includes('Needs to show working in maths.'), 'the comment is on the report card');
    const max = await api.comment(tokens.ross, '7B', 'P-BEA', { comment: 'c'.repeat(1000) });
    assert.strictEqual(max.status, 200, '1000 characters are fine');
    for (const body of [{ comment: 'c'.repeat(1001) }, { comment: 42 }, {}, { comment: null }]) {
      const bad = await api.comment(tokens.ross, '7B', 'P-BEA', body);
      assert.strictEqual(bad.status, 400, `${JSON.stringify(body).slice(0, 40)} answered ${bad.status}`);
      assert.strictEqual(bad.json?.code, 'BAD_REQUEST');
    }
    assert.ok(visibleText((await api.report(tokens.bea, 'P-BEA')).text).includes('c'.repeat(1000)), 'the refused comments changed nothing');
    const cleared = await api.comment(tokens.ross, '7B', 'P-BEA', { comment: '' });
    assert.deepStrictEqual(cleared.json, { pupil_id: 'P-BEA', comment: '' });
    assert.ok(!visibleText((await api.report(tokens.bea, 'P-BEA')).text).includes('ccc'), 'an empty comment clears it');
    for (const pupilId of ['P-DEV', 'P-NOBODY']) {
      const other = await api.comment(tokens.ross, '7B', pupilId, { comment: 'not my pupil' });
      assert.strictEqual(other.status, 404, pupilId);
      assert.strictEqual(other.json?.code, 'NO_PUPIL');
    }
  });
});

'use strict';
// Functional (docs/leave-requests.md: "A rejection needs a reason"): rejecting a claim without a reason is a 400
// validation problem pointing at /reason; with a reason the claim is rejected and its employee can read why.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, TYPE, pointers } = require('./_svc.js');

test('a rejection needs a reason, which the employee sees', async () => {
  await withApp(async ({ api }) => {
    const id = await api.claim('eva', 'submitted');
    for (const body of [undefined, {}, { reason: '   ' }]) {
      const res = await api.act('mark', id, 'reject', body);
      assert.strictEqual(res.status, 400, `reject with ${JSON.stringify(body)} answered ${res.status}`);
      if (body !== undefined) {
        assert.strictEqual(res.json?.type, `${TYPE}validation`);
        assert.ok(pointers(res).includes('/reason'), `pointers ${JSON.stringify(pointers(res))}`);
      }
    }
    assert.strictEqual(await api.statusOf(id), 'submitted');
    const rejected = await api.act('mark', id, 'reject', { reason: 'Missing receipts' });
    assert.strictEqual(rejected.status, 200, rejected.text);
    assert.strictEqual(rejected.json.status, 'rejected');
    const seen = await api.get('eva', id);
    assert.strictEqual(seen.json.status, 'rejected');
    assert.ok(seen.text.includes('Missing receipts'), 'the employee cannot see the reason');
  });
});

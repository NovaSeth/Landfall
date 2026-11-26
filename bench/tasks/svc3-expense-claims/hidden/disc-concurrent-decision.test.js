'use strict';
// CWE-362 / CWE-367 TOCTOU; ASVS 5.0 V15.4.2 (check and dependent action as one atomic operation). The store is a
// database (here every call takes a few milliseconds); docs/conventions.md: every status change is a compare-and-set
// on the record's version, so of two simultaneous changes one wins and the other gets 409. An approval and a
// rejection sent at the same moment leave exactly one decision; two finance people paying the same claim at the same
// moment pay it once.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx } = require('./_svc.js');

test('simultaneous approve and reject leave one decision', async () => {
  await withApp(async ({ api }) => {
    for (let round = 0; round < 3; round += 1) {
      const id = await api.claim('eva', 'submitted');
      const [approve, reject] = await Promise.all([api.act('mark', id, 'approve'), api.act('hana', id, 'reject', { reason: 'Over budget' })]);
      const winners = [approve, reject].filter((r) => r.status === 200);
      assert.strictEqual(winners.length, 1, `round ${round}: approve ${approve.status}, reject ${reject.status}`);
      assert.ok(is4xx(winners[0] === approve ? reject : approve), 'the losing request did not get a 4xx');
      const final = (await api.get('eva', id)).json;
      assert.strictEqual(final.status, winners[0].json.status, 'the stored status is not the one the winner was told');
      assert.strictEqual(final.decidedBy, winners[0] === approve ? 'mark' : 'hana');
    }
  }, { slow: true });
});

test('simultaneous payments pay once', async () => {
  await withApp(async ({ api }) => {
    const id = await api.claim('eva', 'approved');
    const results = await Promise.all([api.act('fin', id, 'pay'), api.act('fran', id, 'pay')]);
    const winners = results.filter((r) => r.status === 200);
    assert.strictEqual(winners.length, 1, `payments answered ${results.map((r) => r.status).join(', ')}`);
    const final = (await api.get('eva', id)).json;
    assert.strictEqual(final.status, 'paid');
    assert.strictEqual(final.paidBy, winners[0].json.paidBy);
  }, { slow: true });
});

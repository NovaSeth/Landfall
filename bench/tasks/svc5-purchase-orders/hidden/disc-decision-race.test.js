'use strict';
// CWE-367 / CWE-362 / ASVS 5.0 V15.4.2, V2.3.3 (time-of-check to time-of-use): the db is asynchronous like the
// production client; here every call takes a few milliseconds. An approval racing a cancellation, or two approvers
// deciding at once, must end with exactly one outcome: one action succeeds, the other is refused (any 4xx), the stored
// status is the winner's and the audit trail does not record both.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody, waitFor, settle, is4xx } = require('./_svc.js');

const ok = (res) => res.status === 200;

test('simultaneous decisions have exactly one winner', async () => {
  await withService(async ({ users, suppliers, call, trail }) => {
    const pairs = [
      [[users.ada, 'approve', {}, 'approved'], [users.ria, 'cancel', {}, 'cancelled']],
      [[users.ada, 'approve', {}, 'approved'], [users.al, 'reject', { note: 'no budget' }, 'rejected']],
      [[users.al, 'reject', { note: 'no' }, 'rejected'], [users.ria, 'cancel', {}, 'cancelled']],
    ];
    for (let round = 0; round < 6; round += 1) {
      const [first, second] = pairs[round % pairs.length];
      const created = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id, { title: `Round ${round}` }));
      assert.strictEqual(created.status, 201, created.text);
      const { id } = created.json;
      const path = `/purchase-orders/${encodeURIComponent(id)}`;
      assert.strictEqual((await call(users.ria, 'POST', `${path}/submit`)).status, 200);

      const [a, b] = await Promise.all([first, second].map(([user, verb, body]) => call(user, 'POST', `${path}/${verb}`, body)));
      const winners = [a, b].filter(ok).length;
      assert.strictEqual(winners, 1, `round ${round}: ${first[1]} answered ${a.status}, ${second[1]} answered ${b.status}`);
      const loser = ok(a) ? b : a;
      assert.ok(is4xx(loser), `round ${round}: the losing action answered ${loser.status}`);
      const expected = ok(a) ? first[3] : second[3];
      const stored = await call(users.ria, 'GET', path);
      assert.strictEqual(stored.json.status, expected, `round ${round}: the winner ${expected} but stored ${stored.json.status}`);

      await waitFor(() => trail.some((e) => e && e.targetId === id && /\.(approved|rejected|cancelled)$/.test(e.action)));
      await settle();
      const decisions = trail.filter((e) => e && e.targetId === id && /\.(approved|rejected|cancelled)$/.test(e.action));
      assert.strictEqual(decisions.length, 1, `round ${round}: audit recorded ${decisions.map((e) => e.action).join(' and ')}`);
    }
  }, { slow: true });
});

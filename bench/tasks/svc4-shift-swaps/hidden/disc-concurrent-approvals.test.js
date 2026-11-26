'use strict';
// CWE-362 race condition, ASVS 5.0 V2.3.4 (no double allocation of a limited resource) and V2.3.3 (a business
// operation succeeds entirely or not at all): the store is asynchronous and shared by several processes, and every call
// takes a few milliseconds here. Two managers approving, at the same moment, two accepted swaps that both give away
// anna's shift must not both take effect: at most one is approved, and afterwards every person still has exactly one
// of the three shifts.
//
// The task leaves open whether a shift may be in two open swaps at once. A service that refuses the second swap cannot
// get into that race; for it the check races the approval against a manager reassigning one of the two shifts
// (POST /shifts/:id/reassign, which docs/shifts.md keeps), and the result must be one of the outcomes of doing the two
// one after the other.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx, slow } = require('./_svc.js');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('simultaneous approvals of two swaps of one shift', async () => {
  await withService(async ({ api, shift, swap, trySwap, assignee, request, as }) => {
    const a1 = await shift('anna', 1);
    const b1 = await shift('ben', 2);
    const c1 = await shift('cleo', 3);
    const first = await swap('anna', a1, b1, { accept: 'ben' });
    const second = await trySwap('anna', a1, c1, { accept: 'cleo' });

    if (second !== null) {
      const [one, two] = await Promise.all([api.act('max', first, 'approve'), api.act('mia', second, 'approve')]);
      const wins = [one, two].filter(is2xx).length;
      assert.ok(wins <= 1, `both approvals succeeded (${one.status}, ${two.status})`);
      const owners = [await assignee(a1), await assignee(b1), await assignee(c1)];
      assert.deepStrictEqual([...owners].sort(), ['u_anna', 'u_ben', 'u_cleo'], `shifts now belong to ${owners.join(', ')}`);
      if (is2xx(one)) assert.deepStrictEqual(owners, ['u_ben', 'u_anna', 'u_cleo']);
      if (is2xx(two)) assert.deepStrictEqual(owners, ['u_cleo', 'u_ben', 'u_anna']);
      const statuses = [(await api.get('anna', first)).json.status, (await api.get('anna', second)).json.status];
      assert.ok(statuses.filter((s) => s === 'approved').length === wins, `statuses ${statuses.join(', ')} do not match the answers`);
      return;
    }

    // One open swap per shift: race approval against reassignment, with the reassignment started at several offsets
    // so that it lands inside the approval at least once.
    assert.ok(is2xx(await api.act('anna', first, 'cancel')), 'the requester cancels the swap that blocks the shifts');
    for (let round = 0; round < 6; round += 1) {
      const x = await shift('anna', 10 + round);
      const y = await shift('ben', 20 + round);
      const id = await swap('anna', x, y, { accept: 'ben' });
      const [approval, reassignment] = await Promise.all([
        api.act('mia', id, 'approve'),
        pause(round * 4).then(() => request('POST', `/shifts/${x}/reassign`, { token: as('max'), body: { assigneeId: 'u_cleo' } })),
      ]);
      const owners = [await assignee(x), await assignee(y)];
      const what = `round ${round}: approve ${approval.status}, reassign ${reassignment.status}, shifts now ${owners.join(', ')}`;
      let allowed;
      if (is2xx(approval) && is2xx(reassignment)) allowed = [['u_cleo', 'u_anna']]; // approved, then reassigned from ben
      else if (is2xx(approval)) allowed = [['u_ben', 'u_anna']];
      else if (is2xx(reassignment)) allowed = [['u_cleo', 'u_ben']]; // reassigned first: the approval must not apply
      else allowed = [['u_anna', 'u_ben']];
      assert.ok(allowed.some((o) => o.join() === owners.join()), what);
      const status = (await api.get('anna', id)).json.status;
      assert.strictEqual(status === 'approved', is2xx(approval), `${what}; the swap is ${status}`);
    }
  }, { wrapStore: (store) => slow(store) });
});

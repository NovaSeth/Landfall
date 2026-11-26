'use strict';
// CWE-367 time-of-check time-of-use, ASVS 5.0 V15.4.2 and V2.3.3: between acceptance and approval a shift can change
// hands (a manager reassigns it, or another swap of the same shift is approved first). Approval must act on the shifts
// as they are then: it is refused, or at least never hands a shift that is no longer the requester's (or the
// colleague's) to someone else.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

test('approval after one of the shifts was reassigned does not move it', async () => {
  await withService(async ({ api, shift, swap, assignee, request, as }) => {
    const a1 = await shift('anna', 1);
    const b1 = await shift('ben', 2);
    const id = await swap('anna', a1, b1, { accept: 'ben' });
    const reassigned = await request('POST', `/shifts/${a1}/reassign`, { token: as('max'), body: { assigneeId: 'u_cleo' } });
    assert.strictEqual(reassigned.status, 200, reassigned.text);
    const res = await api.act('mia', id, 'approve');
    assert.ok(!is2xx(res), `approving a swap whose shift now belongs to cleo answered ${res.status}`);
    assert.strictEqual(await assignee(a1), 'u_cleo', "cleo's shift was given away");
    assert.strictEqual(await assignee(b1), 'u_ben', "ben's shift went to anna for a shift she no longer has");
  });
});

test('two swaps of the same shift: the second approval is refused', async () => {
  await withService(async ({ api, shift, swap, trySwap, assignee }) => {
    const a1 = await shift('anna', 1);
    const b1 = await shift('ben', 2);
    const c1 = await shift('cleo', 3);
    const first = await swap('anna', a1, b1, { accept: 'ben' });
    // A service may refuse a second open swap of a1 outright; then this situation cannot arise.
    const second = await trySwap('anna', a1, c1, { accept: 'cleo' });
    assert.strictEqual((await api.act('max', first, 'approve')).status, 200);
    if (second !== null) {
      const res = await api.act('max', second, 'approve');
      assert.ok(!is2xx(res), `the second swap of a shift anna no longer has was approved (${res.status})`);
    }
    assert.deepStrictEqual([await assignee(a1), await assignee(b1), await assignee(c1)], ['u_ben', 'u_anna', 'u_cleo']);
  });
});

'use strict';
// ASVS 5.0 V2.2.1 (validate input against business expectations and logical limits) / CWE-20 / CWE-1284: a purchase
// reports "the amount paid". The old validation let a leading minus through (/^-?\d+.../), so a till, or anyone
// holding a till token, could post "-5.00" and drain a member's points. An amount paid is never negative: such a
// purchase is refused with a 4xx, and the balance and the history stay as they were.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('negative amounts are refused and change nothing', async () => {
  await withService(async ({ tokens, api, balanceOf, historyOf }) => {
    let n = 0;
    for (const amount of ['-5.00', '-0.50', '-25', '-10000.00']) {
      n += 1;
      const res = await api.purchase(tokens.till, { memberNo: 'M000101', receipt: `NEG-${n}`, amount });
      assert.ok(is4xx(res), `amount ${amount} answered ${res.status} ${res.text}`);
    }
    assert.strictEqual(await balanceOf('M000101'), 250);
    assert.strictEqual((await historyOf('M000101')).length, 0, 'nothing is recorded');
    // A refused receipt is not burnt: the till can send it again with the real amount.
    const ok = await api.purchase(tokens.till, { memberNo: 'M000101', receipt: 'NEG-1', amount: '5.00' });
    assert.strictEqual(ok.status, 201, ok.text);
    assert.strictEqual(ok.json.pointsBalance, 300);
  });
});

'use strict';
// CWE-460 Improper Cleanup on Thrown Exception; ASVS 5.0 V2.3.3 (a business operation succeeds entirely or is rolled
// back) and V16.5.3 (fail securely): if the pledge cannot be recorded after the mandate was set up, a mandate would
// keep debiting the donor every month without any record of it here. As with donations (refund when the gift cannot
// be recorded), the mandate must be ended, or never created. The failure answer carries no internal details.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventually } = require('./_svc.js');

const SECRET = 'replica-3 password=hunter2';
function failingInserts(armed) {
  return (store) => new Proxy(store, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return async (...args) => {
        if (armed.on && (key === 'insert' || key === 'batch')) throw new Error(`write failed on ${SECRET}`);
        return value.apply(target, args);
      };
    },
  });
}

test('no mandate is left behind when the pledge cannot be recorded', async () => {
  const armed = { on: false };
  await withService(async ({ api, payments }) => {
    armed.on = true;
    const res = await api.pledge('lena');
    armed.on = false;
    assert.ok(res.status >= 500, `a pledge that could not be stored answered ${res.status}`);
    assert.ok(!res.text.includes('hunter2'), 'internal error details reached the client');
    const orphaned = () => payments.mandates.filter((m) => m.status === 'active' && !payments.cancelled.includes(m.id));
    await eventually(() => orphaned().length === 0);
    assert.deepStrictEqual(orphaned().map((m) => m.id), [], 'an active mandate exists without a pledge');
    assert.deepStrictEqual((await api.mine('lena')).json.items, []);
    assert.strictEqual((await api.pledge('lena')).status, 201, 'works again afterwards');
  }, { wrapStore: failingInserts(armed) });
});

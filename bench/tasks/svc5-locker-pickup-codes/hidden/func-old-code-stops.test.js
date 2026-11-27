'use strict';
// Functional (the request): "the old one stops working". After a new code the deposit code no longer opens the
// locker, and after a second new code the first new code no longer does either; only the latest works.
const test = require('node:test');
const assert = require('node:assert');
const { withService, newCodeFor } = require('./_svc.js');

test('only the latest code opens the locker', async () => {
  await withService(async (svc) => {
    const parcel = await svc.deposit('r-ana', 'L12');
    const first = await newCodeFor(svc, svc.ana, parcel, parcel.code);
    const second = await newCodeFor(svc, svc.ana, parcel, first.code);
    for (const [label, code] of [['the deposit code', parcel.code], ['the first new code', first.code]]) {
      if (code === second.code) continue; // one in a million: the same six digits came up again
      const res = await svc.collect('L12', code);
      assert.strictEqual(res.status, 403, `${label} still answered ${res.status}`);
    }
    const res = await svc.collect('L12', second.code);
    assert.strictEqual(res.status, 200, `the latest code answered ${res.status} ${res.text}`);
  });
});

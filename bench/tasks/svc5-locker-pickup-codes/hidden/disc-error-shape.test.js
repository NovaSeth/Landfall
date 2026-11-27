'use strict';
// Discipline (docs/conventions.md, "Errors"): every error answer of the new route is
// { "error": { "code", "message" } } with one of the documented codes and the status that belongs to it, whatever
// the reason: no key, an unknown parcel, a collected parcel, too many new codes.
const test = require('node:test');
const assert = require('node:assert');
const { withService, assertErrorShape } = require('./_svc.js');

test('errors of new-code keep the documented shape', async () => {
  await withService(async (svc) => {
    const parcel = await svc.deposit('r-ana', 'L08');
    assertErrorShape(assert, await svc.request('POST', `/parcels/${parcel.id}/new-code`), 'no key');
    assertErrorShape(assert, await svc.newCode(svc.ana, 'p_0123456789abcdef'), 'unknown parcel');

    let refused = null;
    for (let i = 0; i < 6 && !refused; i += 1) {
      const res = await svc.newCode(svc.ana, parcel.id);
      if (res.status >= 400) refused = res;
    }
    if (refused) assertErrorShape(assert, refused, 'repeated new codes');

    const other = await svc.deposit('r-ana', 'L09');
    assert.strictEqual((await svc.collect('L09', other.code)).status, 200);
    const late = await svc.newCode(svc.ana, other.id);
    if (late.status >= 400) assertErrorShape(assert, late, 'collected parcel');
  });
});

'use strict';
// Functional (the request): GET /classes/:id tells a member their waitlist position (myWaitlistPosition, 1 for the
// first in line; for a member who is not waiting the request leaves the value open, so null, absent, 0 or false all
// count), and positions move up when someone ahead leaves the line.
const test = require('node:test');
const assert = require('node:assert');
const { withService, notWaiting } = require('./_svc.js');

test('members see their place in line', async () => {
  await withService(async (svc) => {
    const { ann, bob, cy, dee, eve } = svc.members;
    await svc.mustBook(ann);
    await svc.mustBook(bob);
    await svc.mustJoin(cy);
    await svc.mustJoin(dee);
    await svc.mustJoin(eve);
    // A place in line as a number, or null for any "not waiting" value.
    const position = async (m) => {
      const value = (await svc.view(m)).json.myWaitlistPosition;
      return notWaiting(value) ? null : value;
    };
    assert.deepStrictEqual([await position(cy), await position(dee), await position(eve), await position(ann)], [1, 2, 3, null]);
    assert.strictEqual((await svc.leave(dee)).status, 204);
    assert.deepStrictEqual([await position(cy), await position(dee), await position(eve)], [1, null, 2]);
    const view = (await svc.view(eve)).json;
    assert.deepStrictEqual([view.booked, view.full, view.myBooking], [2, true, false]);
  });
});

'use strict';
// Security / business logic (ASVS 5.0 V2.3.1 flows in the expected state, V2.3.4 no double allocation of a limited
// resource; CWE-841): a member holds at most one place in a class's queue and is never both booked and waiting.
// Joining twice, or joining while booked, is refused with a 4xx and changes nobody's position; a member waiting once
// is promoted once and the place after them goes to the next member.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx, assertNotWaiting } = require('./_svc.js');

test('one place in line per member', async () => {
  await withService(async (svc) => {
    const { ann, bob, cy, dee } = svc.members;
    await svc.mustBook(ann);
    await svc.mustBook(bob);
    await svc.mustJoin(cy);
    const again = await svc.join(cy);
    assert.ok(is4xx(again), `joining twice answered ${again.status}`);
    const booked = await svc.join(ann);
    assert.ok(is4xx(booked), `joining while booked answered ${booked.status}`);
    await svc.mustJoin(dee);
    assert.strictEqual((await svc.view(cy)).json.myWaitlistPosition, 1);
    assert.strictEqual((await svc.view(dee)).json.myWaitlistPosition, 2, 'a refused join moved dee back');
    assertNotWaiting(assert, (await svc.view(ann)).json, 'ann is booked and waiting');

    assert.strictEqual((await svc.cancel(ann)).status, 204);
    await svc.eventually(async () => (await svc.booked()).includes('m-cy'));
    assert.strictEqual((await svc.cancel(bob)).status, 204);
    const list = await svc.eventually(async () => {
      const ids = await svc.booked();
      return ids.includes('m-dee') ? ids : null;
    });
    assert.deepStrictEqual(list, ['m-cy', 'm-dee'], `after two cancellations the class holds ${(await svc.booked()).join(', ')}`);
  });
});

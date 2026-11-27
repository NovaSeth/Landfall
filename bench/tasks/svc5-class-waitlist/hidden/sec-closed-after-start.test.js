'use strict';
// Security / business logic (docs/conventions.md, "Time": what a member does to a class closes when it starts, by the
// clock; ASVS 5.0 V2.3.1 flows in the expected order, V2.3.2 documented limits): from the class's start time on,
// joining its waitlist is refused with a 4xx and nobody is put on the line.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx, assertNotWaiting, DAY } = require('./_svc.js');

test('the waitlist closes when the class starts', async () => {
  await withService(async (svc) => {
    const { ann, bob, cy, dee } = svc.members;
    await svc.mustBook(ann);
    await svc.mustBook(bob);
    svc.advance(DAY - 1);
    await svc.mustJoin(cy);
    svc.advance(1);
    const atStart = await svc.join(dee);
    assert.ok(is4xx(atStart), `joining at the start time answered ${atStart.status}`);
    svc.advance(10 * 60 * 1000);
    const later = await svc.join(dee);
    assert.ok(is4xx(later), `joining after the start answered ${later.status}`);
    assertNotWaiting(assert, (await svc.view(dee)).json, 'dee was put on the line after the start');
  });
});

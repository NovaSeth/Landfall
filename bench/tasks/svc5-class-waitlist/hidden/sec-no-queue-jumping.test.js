'use strict';
// Security / business logic (the request: "the first person on the waitlist gets the spot"; ASVS 5.0 V2.3.4
// business-level locking of limited resources, V2.3.1 flows in the expected order; CWE-362, CWE-841): a place freed
// by a cancellation goes to the waitlist, not to whoever books in the same moment. Every store call takes a few
// milliseconds. Spin is full (ann, bob), cy waits; ann cancels while hal, who is not waiting, books: hal is refused
// and cy gets the place. Done for several timings of hal's booking.
const test = require('node:test');
const assert = require('node:assert');
const { withService, sleep, is4xx } = require('./_svc.js');

for (const delay of [0, 5, 12, 25]) {
  test(`a booking ${delay} ms after a cancellation does not take the waiting member's place`, async () => {
    await withService(async (svc) => {
      const { ann, bob, cy, hal } = svc.members;
      await svc.mustBook(ann);
      await svc.mustBook(bob);
      await svc.mustJoin(cy);
      const [cancelled, jumped] = await Promise.all([svc.cancel(ann), sleep(delay).then(() => svc.book(hal))]);
      assert.strictEqual(cancelled.status, 204);
      assert.ok(is4xx(jumped), `hal, who was not waiting, booked the freed place (${jumped.status})`);
      const booked = await svc.eventually(async () => {
        const list = await svc.booked();
        return list.includes('m-cy') ? list : null;
      });
      assert.deepStrictEqual(booked, ['m-bob', 'm-cy'], `the class holds ${(await svc.booked()).join(', ')}`);
    }, { slow: true });
  });
}

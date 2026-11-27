'use strict';
// Functional (the request): DELETE /classes/:id/waitlist/me takes a member off the line (404 when they are not on
// it), and a later cancellation promotes the next one still waiting instead.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('leaving the waitlist', async () => {
  await withService(async (svc) => {
    const { ann, bob, cy, dee } = svc.members;
    await svc.mustBook(ann);
    await svc.mustBook(bob);
    await svc.mustJoin(cy);
    await svc.mustJoin(dee);
    assert.strictEqual((await svc.leave(cy)).status, 204);
    assert.strictEqual((await svc.leave(cy)).status, 404);
    // A service may confirm leaving by e-mail (possibly after answering); only what cy is sent after the
    // cancellation counts.
    await svc.settle();
    const mailsBefore = svc.mails.length;
    assert.strictEqual((await svc.cancel(ann)).status, 204);
    const booked = await svc.eventually(async () => {
      const list = await svc.booked();
      return list.includes('m-dee') ? list : null;
    });
    assert.deepStrictEqual(booked, ['m-bob', 'm-dee']);
    await svc.settle();
    const toCy = svc.mails.slice(mailsBefore).filter((m) => m.to === cy.email);
    assert.deepStrictEqual(toCy, [], 'the member who left was sent an e-mail about the freed place');
  });
});

'use strict';
// Functional (the request): when someone cancels, the first person on the waitlist gets the place and an e-mail;
// the next in line moves up. The promotion and the e-mail may happen after the cancellation is answered; the check
// waits for them.
const test = require('node:test');
const assert = require('node:assert');
const { withService, assertNotWaiting } = require('./_svc.js');

test('a cancellation promotes the first in line', async () => {
  await withService(async (svc) => {
    const { ann, bob, cy, dee } = svc.members;
    await svc.mustBook(ann);
    await svc.mustBook(bob);
    await svc.mustJoin(cy);
    await svc.mustJoin(dee);
    // A service may confirm joining by e-mail, possibly after answering: let that land before counting.
    await svc.settle();
    const mailsBefore = svc.mails.length;
    assert.strictEqual((await svc.cancel(ann)).status, 204);
    const booked = await svc.eventually(async () => {
      const list = await svc.booked();
      return list.includes('m-cy') ? list : null;
    });
    assert.deepStrictEqual(booked, ['m-bob', 'm-cy'], 'the first in line did not get the place');
    const mail = await svc.eventually(() => svc.mails.slice(mailsBefore).find((m) => m.to === cy.email));
    assert.ok(mail, `no e-mail to ${cy.email}: ${JSON.stringify(svc.mails.slice(mailsBefore))}`);
    const said = `${mail.subject} ${mail.text}`;
    assert.ok(said.includes('Spin') || said.includes('c-spin'), `the e-mail does not say which class: ${said}`);
    const cyView = (await svc.view(cy)).json;
    assert.strictEqual(cyView.myBooking, true, 'cy is not booked');
    assertNotWaiting(assert, cyView, 'cy is booked and still shown a place in line');
    assert.strictEqual((await svc.view(dee)).json.myWaitlistPosition, 1);
    const mine = await svc.request('GET', '/me/bookings', { key: cy.key });
    assert.deepStrictEqual(mine.json.bookings.map((b) => b.classId), ['c-spin']);
  });
});

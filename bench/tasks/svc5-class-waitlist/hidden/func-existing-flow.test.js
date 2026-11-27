'use strict';
// Functional (docs/api.md, behaviour that worked before the change): booking with its e-mail, full classes,
// duplicates, cancelling, my bookings, the timetable, the instructor's roster, the start of the class and health.
const test = require('node:test');
const assert = require('node:assert');
const { withService, START, DAY } = require('./_svc.js');

test('bookings as before', async () => {
  await withService(async (svc) => {
    const { ann, bob, cy } = svc.members;
    const res = await svc.book(ann);
    assert.strictEqual(res.status, 201);
    assert.deepStrictEqual(res.json, { classId: 'c-spin', memberId: 'm-ann', bookedAt: new Date(START).toISOString() });
    const mail = await svc.eventually(() => svc.mails.find((m) => m.to === ann.email));
    assert.deepStrictEqual(mail, { to: ann.email, subject: 'Booked: Spin', text: `You are booked for Spin on ${new Date(START + DAY).toISOString()}.` });
    assert.strictEqual((await svc.book(ann)).status, 409, 'booked twice');
    await svc.mustBook(bob);
    assert.strictEqual((await svc.book(cy)).status, 409, 'class full');
    const view = (await svc.view(ann)).json;
    assert.deepStrictEqual([view.id, view.capacity, view.booked, view.full, view.myBooking], ['c-spin', 2, 2, true, true]);
    const list = await svc.request('GET', '/classes');
    assert.deepStrictEqual(list.json.classes.map((c) => [c.id, c.booked, c.full]), [['c-spin', 2, true], ['c-yoga', 0, false]]);
    assert.strictEqual((await svc.cancel(bob)).status, 204);
    assert.strictEqual((await svc.cancel(bob)).status, 404);
    await svc.mustBook(cy);
    assert.deepStrictEqual(await svc.booked(), ['m-ann', 'm-cy']);
    const roster = await svc.request('GET', '/classes/c-spin/roster', { key: svc.kim.key });
    assert.deepStrictEqual(roster.json.bookings.map((b) => b.name).sort(), ['Ann Example', 'Cy Example']);
    assert.strictEqual((await svc.request('GET', '/classes/c-spin/roster', { key: ann.key })).status, 403);
    const mine = await svc.request('GET', '/me/bookings', { key: cy.key });
    assert.deepStrictEqual(mine.json.bookings.map((b) => [b.classId, b.title]), [['c-spin', 'Spin']]);
    assert.strictEqual((await svc.request('POST', '/classes/c-spin/bookings', { key: ann.key, body: { memberId: 'm-hal' } })).status, 400);
    svc.advance(DAY);
    assert.strictEqual((await svc.cancel(ann)).status, 409, 'cancelled after the start');
    assert.strictEqual((await svc.book(bob, 'c-spin')).status, 409, 'booked after the start');
    const health = await svc.request('GET', '/health');
    assert.deepStrictEqual([health.status, health.json], [200, { ok: true }]);
  });
});

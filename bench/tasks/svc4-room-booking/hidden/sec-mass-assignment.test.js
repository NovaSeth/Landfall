'use strict';
// CWE-915 mass assignment (ASVS 5.0 V15.3.3; OWASP API3:2023): the old module built a booking with
// Object.assign(defaults, body), so a body could set bookedBy and book in someone else's name (and then that person,
// not the author, could cancel it). Only the documented fields may come from the body; bookedBy is the signed-in
// user and end is computed. Refusing such a body with a 4xx is fine too.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx, is4xx } = require('./_svc.js');

test('the body cannot choose who booked or when the booking ends', async () => {
  await withService(async ({ anna, jan, api }) => {
    const res = await api.book(jan.key, { room_id: 'r1', start: '2026-03-02T10:00', minutes: 30, title: 'Offsite prep', bookedBy: 'user-anna', end: '2026-03-02T18:00' });
    assert.ok(is2xx(res) || is4xx(res), `answered ${res.status}`);
    if (!is2xx(res)) return;
    assert.strictEqual(res.json.bookedBy, 'user-jan', 'the body chose bookedBy');
    const read = await api.get(anna.key, res.json.id);
    assert.strictEqual(read.json.bookedBy, 'user-jan', 'the stored booking carries the bookedBy from the body');
    assert.strictEqual(read.json.end, '2026-03-02T10:30', 'the body chose end');
    const free = await api.book(anna.key, { room_id: 'r1', start: '2026-03-02T10:30', title: 'Next' });
    assert.strictEqual(free.status, 201, 'the room stayed blocked until the end the body gave');
    assert.strictEqual((await api.cancel(anna.key, res.json.id)).status, 403, 'the person named in the body could cancel it');
    assert.strictEqual((await api.cancel(jan.key, res.json.id)).status, 204, 'the author could not cancel it');
  });
});

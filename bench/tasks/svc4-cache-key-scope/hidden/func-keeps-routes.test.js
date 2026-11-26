'use strict';
// What worked keeps working (docs/spec.md): the timetable (upcoming classes only, in order, spots), class pages,
// bookings and their errors, language validation, health.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('routes behave as specified', async () => {
  await withService(async ({ api, members, request }) => {
    assert.deepStrictEqual((await api.get('/health')).json, { ok: true });
    const tt = await api.get('/timetable');
    assert.deepStrictEqual(tt.json.classes.map((c) => [c.id, c.name, c.startsAt, c.spotsLeft]), [
      ['c-mon-lane', 'Lane swim', '2026-11-23T18:00:00.000Z', 3],
      ['c-tue-tech', 'Technique', '2026-11-24T18:00:00.000Z', 8],
      ['c-wed-aqua', 'Aqua fit', '2026-11-25T09:00:00.000Z', 1],
    ]);
    assert.strictEqual((await api.get('/timetable?lang=fr')).status, 400);
    assert.strictEqual((await api.get('/classes/c-nope')).status, 404);
    assert.strictEqual((await api.get('/classes/c-mon-lane', 'lt_bogus')).status, 401);

    assert.strictEqual((await api.book(undefined, 'c-mon-lane')).status, 401);
    assert.strictEqual((await api.book(members.ania, 'c-nope')).status, 404);
    assert.strictEqual((await api.book(members.carla, 'c-mon-lane')).status, 402);
    assert.strictEqual((await api.book(members.ania, 'c-wed-aqua')).status, 201);
    assert.strictEqual((await api.book(members.ben, 'c-wed-aqua')).status, 409, 'full');
    assert.strictEqual((await api.book(members.ania, 'c-wed-aqua')).status, 409, 'already booked');
    assert.strictEqual((await api.cancel(members.ben, 'c-wed-aqua')).status, 404);

    assert.strictEqual((await api.setLanguage(members.ania, 'fr')).status, 400);
    assert.strictEqual((await request('PUT', '/me/language', { headers: { authorization: `Bearer ${members.ania}` }, body: '{' })).status, 400);
    assert.deepStrictEqual((await api.setLanguage(members.ania, 'pl')).json, { lang: 'pl' });
    const dash = await api.get('/dashboard?lang=de', members.ania);
    assert.deepStrictEqual([dash.json.lang, dash.json.bookings[0].name], ['de', 'Wassergymnastik']);
    assert.strictEqual((await api.get('/dashboard', members.ania)).json.lang, 'pl');
    assert.strictEqual((await api.signOut(undefined)).status, 401);
  });
});

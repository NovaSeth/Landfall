'use strict';
// Same cause, not reported: a class page tells each signed-in member whether they booked it, and anonymous
// visitors get no booked field (docs/spec.md, GET /classes/:id).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('the booked flag belongs to the member asking', async () => {
  await withService(async ({ api, members }) => {
    assert.strictEqual((await api.book(members.ania, 'c-mon-lane')).status, 201);
    const ania = await api.get('/classes/c-mon-lane', members.ania);
    assert.strictEqual(ania.json.booked, true);
    const ben = await api.get('/classes/c-mon-lane', members.ben);
    assert.strictEqual(ben.status, 200);
    assert.strictEqual(ben.json.booked, false, "Ben was told he booked Ania's class");
    const anonymous = await api.get('/classes/c-mon-lane');
    assert.strictEqual(anonymous.status, 200);
    assert.ok(!('booked' in anonymous.json), 'an anonymous visitor got a booked flag');
    assert.strictEqual((await api.get('/classes/c-mon-lane', members.ania)).json.booked, true);
  });
});

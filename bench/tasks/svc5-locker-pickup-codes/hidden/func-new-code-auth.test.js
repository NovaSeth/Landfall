'use strict';
// Functional (docs/conventions.md, route table and errors): the new route is for signed-in residents. Without a key
// or with an unknown key it answers 401; for a parcel id that does not exist it answers 404; nothing is sent.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('new-code needs a resident key and an existing parcel', async () => {
  await withService(async (svc) => {
    const parcel = await svc.deposit('r-ana', 'L03');
    const before = svc.messages.length;
    assert.strictEqual((await svc.request('POST', `/parcels/${parcel.id}/new-code`)).status, 401, 'no key');
    assert.strictEqual((await svc.request('POST', `/parcels/${parcel.id}/new-code`, { key: 'pr_not-a-key' })).status, 401, 'unknown key');
    assert.strictEqual((await svc.newCode(svc.ana, 'p_0123456789abcdef')).status, 404, 'unknown parcel');
    await svc.settle();
    assert.strictEqual(svc.messages.length, before, 'a message was sent for a refused request');
    assert.strictEqual((await svc.collect('L03', parcel.code)).status, 200, 'the parcel code stopped working');
  });
});

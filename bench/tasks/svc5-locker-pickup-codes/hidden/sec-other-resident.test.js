'use strict';
// Security (ASVS 5.0 V8.2.2 data-specific access, CWE-639 authorization bypass through a user-controlled key; the
// rule of docs/conventions.md that another resident's parcel is answered exactly like an unknown one): a resident
// asking for a new code for someone else's parcel gets 404 not_found, no message goes to anyone, and the owner's
// code keeps working (otherwise anyone could invalidate a neighbour's code or trigger messages to them).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test("another resident's parcel is not found", async () => {
  await withService(async (svc) => {
    const parcel = await svc.deposit('r-ana', 'L21');
    const before = svc.messages.length;
    const res = await svc.newCode(svc.ben, parcel.id);
    assert.strictEqual(res.status, 404, `another resident got ${res.status}`);
    const unknown = await svc.newCode(svc.ben, 'p_0123456789abcdef');
    assert.deepStrictEqual(res.json && res.json.error && res.json.error.code, unknown.json && unknown.json.error && unknown.json.error.code, 'the answer differs from the one for an unknown parcel');
    await svc.settle();
    assert.strictEqual(svc.messages.length, before, `messages were sent: ${JSON.stringify(svc.messages.slice(before))}`);
    const opened = await svc.collect('L21', parcel.code);
    assert.strictEqual(opened.status, 200, "the owner's code stopped working");
  });
});

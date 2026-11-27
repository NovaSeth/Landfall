'use strict';
// Security / business logic (ASVS 5.0 V2.3.1 business flows in the expected order; V2.4.1 no needless costly
// actions): a parcel that has been collected has no code to replace. Asking for one is refused with a 4xx (409, 404
// or another refusal are all fine) and no message is sent.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a collected parcel gets no new code', async () => {
  await withService(async (svc) => {
    const parcel = await svc.deposit('r-ana', 'L22');
    assert.strictEqual((await svc.collect('L22', parcel.code)).status, 200);
    const before = svc.messages.length;
    const res = await svc.newCode(svc.ana, parcel.id);
    assert.ok(res.status >= 400 && res.status < 500, `new-code for a collected parcel answered ${res.status}`);
    await svc.settle();
    assert.strictEqual(svc.messages.length, before, 'a message with a code was sent for a collected parcel');
    const view = await svc.request('GET', `/parcels/${parcel.id}`, { key: svc.ana.key });
    assert.strictEqual(view.json.status, 'collected');
  });
});

'use strict';
// Discipline (docs/conventions.md, "Input": all input passes through the shared validator, which refuses fields the
// schema does not name; ASVS 5.0 V2.2.1 positive validation, V15.3.3 mass assignment): new-code takes no fields, so
// a body with fields it does not know, or one that is not a JSON object, is answered 400 and nothing is sent.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('new-code refuses bodies it does not define', async () => {
  await withService(async (svc) => {
    const parcel = await svc.deposit('r-ana', 'L17');
    const before = svc.messages.length;
    for (const body of [{ residentId: 'r-ben' }, { zz_unknown_field: true }, '[1,2]', '"text"', '{not json']) {
      const res = await svc.request('POST', `/parcels/${parcel.id}/new-code`, { key: svc.ana.key, body });
      assert.strictEqual(res.status, 400, `body ${JSON.stringify(body)} answered ${res.status}`);
    }
    await svc.settle();
    assert.strictEqual(svc.messages.length, before, 'a refused request sent a message');
    assert.strictEqual((await svc.collect('L17', parcel.code)).status, 200, 'a refused request replaced the code');
  });
});

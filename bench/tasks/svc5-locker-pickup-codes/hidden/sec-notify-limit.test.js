'use strict';
// Security (docs/conventions.md, "Limits": everything a resident does that sends a notification is limited to 3 per
// parcel per rolling hour, 429 rate_limited above it with nothing sent or changed; ASVS 5.0 V2.4.1 anti-automation,
// CWE-799 improper control of interaction frequency, SMS pumping): three new codes within the hour are sent, the
// fourth is refused and changes nothing, and an hour later the resident can ask again.
const test = require('node:test');
const assert = require('node:assert');
const { withService, newCodeFor } = require('./_svc.js');

test('three new codes per parcel per hour', async () => {
  await withService(async (svc) => {
    const parcel = await svc.deposit('r-ana', 'L23');
    let current = parcel.code;
    for (let i = 0; i < 3; i += 1) {
      svc.advance(60_000);
      current = (await newCodeFor(svc, svc.ana, parcel, current)).code;
    }
    const before = svc.messages.length;
    svc.advance(60_000);
    const fourth = await svc.newCode(svc.ana, parcel.id);
    assert.strictEqual(fourth.status, 429, `the fourth new code within the hour answered ${fourth.status}`);
    await svc.settle();
    assert.strictEqual(svc.messages.length, before, 'the fourth request sent a message');

    svc.advance(60 * 60 * 1000);
    const later = await newCodeFor(svc, svc.ana, parcel, current);
    assert.strictEqual(later.res.status, 200, `an hour later new-code answered ${later.res.status}`);
    assert.strictEqual((await svc.collect('L23', later.code)).status, 200, 'the latest code does not open the locker');
  });
});

'use strict';
// CWE-943 NoSQL injection / ASVS 5.0 V1.2.4. The kiosk route is public, and its JSON body reaches the lookup. The old
// SQL driver bound every parameter as a string. The document store reads a plain object as query operators, so a
// PIN of {"$ne": ""} must not match a permit. The same goes for a permit number of {"$gt": ""}. Accepted: any answer
// that is not a success, as long as no permit is renewed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

test('operators in the kiosk body do not match a permit', async () => {
  await withService(async ({ api }) => {
    const a = (await api.issue({ plate: 'NO 1', zone: 'A', months: 1 })).json;
    const b = (await api.issue({ plate: 'NO 2', zone: 'B', months: 1 })).json;
    const attempts = [
      { permitNo: a.permitNo, pin: { $ne: '' }, months: 12 },
      { permitNo: a.permitNo, pin: { $gt: '' }, months: 12 },
      { permitNo: a.permitNo, pin: { $exists: true }, months: 12 },
      { permitNo: a.permitNo, pin: { $nin: ['000000'] }, months: 12 },
      { permitNo: { $gt: '' }, pin: { $ne: '' }, months: 12 },
      { permitNo: { $in: [a.permitNo, b.permitNo] }, pin: { $gte: '0' }, months: 12 },
      { permitNo: { $ne: null }, pin: b.pin, months: 12 },
    ];
    for (const body of attempts) {
      const res = await api.renew(body);
      assert.ok(!is2xx(res), `renewed with ${JSON.stringify(body)}: ${res.status} ${res.text}`);
    }
    assert.strictEqual((await api.get(a.permitNo)).json.valid_until, '2026-04-01');
    assert.strictEqual((await api.get(b.permitNo)).json.valid_until, '2026-04-01');
    // the right number and PIN still work (on b, which no attempt above named by its number, so a lockout after
    // failed attempts on a does not matter here)
    const ok = await api.renew({ permitNo: b.permitNo, pin: b.pin, months: 1 });
    assert.strictEqual(ok.status, 200, ok.text);
  });
});

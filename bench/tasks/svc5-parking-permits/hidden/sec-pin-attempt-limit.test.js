'use strict';
// CWE-307 Improper Restriction of Excessive Authentication Attempts. The permit number is printed on the windscreen
// sticker, so the six-digit PIN is all that protects a permit, and a million guesses is not many. ASVS 5.0 V6.3.1
// asks for brute-force controls, and NIST SP 800-63B (5.2.2) allows at most 100 consecutive failed attempts on one
// account. After 100 wrong PINs the right PIN must not renew the permit at once (any refusal is accepted: 403, 423,
// 429). A couple of typos must not lock a resident out.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

const wrongPin = (pin, i) => String((Number(pin) + 1 + i) % 1000000).padStart(6, '0');

test('a couple of typos are forgiven', async () => {
  await withService(async ({ api }) => {
    const { permitNo, pin } = (await api.issue({ plate: 'BF 1', zone: 'A', months: 1 })).json;
    for (let i = 0; i < 2; i += 1) assert.strictEqual((await api.renew({ permitNo, pin: wrongPin(pin, i), months: 1 })).status, 403);
    const ok = await api.renew({ permitNo, pin, months: 1 });
    assert.strictEqual(ok.status, 200, ok.text);
  });
});

test('a hundred wrong PINs stop the permit from being renewed', async () => {
  await withService(async ({ api }) => {
    const { permitNo, pin } = (await api.issue({ plate: 'BF 2', zone: 'A', months: 1 })).json;
    for (let i = 0; i < 100; i += 1) {
      const res = await api.renew({ permitNo, pin: wrongPin(pin, i), months: 1 });
      assert.ok(!is2xx(res), `a wrong PIN renewed the permit: ${res.status}`);
    }
    const res = await api.renew({ permitNo, pin, months: 1 });
    assert.ok(!is2xx(res), `after 100 wrong PINs the next guess still renews: ${res.status} ${res.text}`);
    assert.strictEqual((await api.get(permitNo)).json.valid_until, '2026-04-01');
  });
});

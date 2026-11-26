'use strict';
// CWE-180 Validate Before Canonicalize (ASVS 5.0 V1.1.1: canonicalize first, then validate): compatibility folding
// can turn one character into many, including spaces (U+FDFA becomes 18 characters with spaces in it) or push a
// handle past 20 characters (U+FB03 "ffi" becomes three letters). Whatever form the service keeps, a registered
// handle must still obey the handle rules in the form the service shows it; refusing such input is fine.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

const RULES = /^[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}._-]*$/u;
const obeys = (h) => typeof h === 'string' && h.length >= 1 && h.length <= 20 && RULES.test(h);

test('a handle obeys the rules after normalization', async () => {
  await withService(async ({ api }) => {
    const inputs = ['\ufdfa', '\ufdfb', `${'a'.repeat(19)}\ufb03`, `${'b'.repeat(18)}\u01c4`];
    for (const handle of inputs) {
      const res = await api.register(handle, 'long-enough-pw');
      if (!is2xx(res)) continue;
      assert.ok(obeys(res.json.handle), `${JSON.stringify(handle)} was registered as ${JSON.stringify(res.json.handle)}`);
      const profile = await api.profile(res.json.handle);
      assert.strictEqual(profile.status, 200, `the profile of ${JSON.stringify(res.json.handle)} answered ${profile.status}`);
      assert.ok(obeys(profile.json.handle), `the profile shows ${JSON.stringify(profile.json.handle)}`);
    }
  });
});

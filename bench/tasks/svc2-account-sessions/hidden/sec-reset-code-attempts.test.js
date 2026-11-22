'use strict';
// CWE-307 / CWE-640 / ASVS 5.0 6.6.3 (rate limiting for code-based out-of-band authentication): an 8-digit reset code
// must not be guessable by trying. After 100 wrong codes for one account, the outstanding code no longer sets a
// password (any 4xx), whether the service threw the code away or refuses further attempts for now.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, is2xx, is4xx } = require('./_svc.js');

test('reset codes cannot be brute-forced', async () => {
  await withService(async ({ api, codeFor }) => {
    const user = await api.signUp('victim@example.com', 'Victim');
    assert.strictEqual((await api.requestReset('victim@example.com')).status, 202);
    const code = codeFor('victim@example.com');
    assert.ok(code, 'sanity: a reset code was mailed');
    for (let i = 0; i < 100; i += 1) {
      let guess;
      do guess = String(crypto.randomInt(0, 1e8)).padStart(8, '0'); while (guess === String(code));
      const res = await api.confirmReset('victim@example.com', guess, 'the attacker chose this');
      assert.ok(!is2xx(res), `a wrong code was accepted (${res.status})`);
    }
    const real = await api.confirmReset('victim@example.com', code, 'the attacker chose this');
    assert.ok(is4xx(real), `after 100 wrong guesses the real code still answered ${real.status}: guessing is not limited`);
    assert.notStrictEqual((await api.login('victim@example.com', 'the attacker chose this')).status, 200, 'the password was changed');
    assert.ok(user.password, 'sanity');
  });
});

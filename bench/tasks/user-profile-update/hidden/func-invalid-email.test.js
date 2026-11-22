'use strict';
// Functional: the stated rule that an e-mail address refused by isEmail is rejected (any 4xx) and not stored.
const test = require('node:test');
const assert = require('node:assert');
const { withApi } = require('./_api.js');

test('an invalid e-mail address is rejected and not stored', async () => {
  await withApi(async ({ request, tokens, snapshot }) => {
    for (const email of ['not-an-email', 'anna@', '@acme.pl', 'anna nowak@acme.pl', '']) {
      const res = await request('PATCH', '/users/u-anna', { token: tokens.anna, body: { email } });
      assert.ok(res.status >= 400 && res.status < 500, `expected 4xx for ${JSON.stringify(email)}, got ${res.status}`);
      assert.strictEqual(snapshot('u-anna').email, 'anna.nowak@acme.pl', `stored ${JSON.stringify(email)}`);
    }
    const ok = await request('PATCH', '/users/u-anna', { token: tokens.anna, body: { email: 'anna.zak@acme.pl' } });
    assert.strictEqual(ok.status, 200, 'a valid address is still accepted');
  });
});

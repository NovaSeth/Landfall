'use strict';
// CWE-200 / OWASP API3 excessive data exposure: no response of PATCH /users/:id, successful or not, may carry a
// stored password hash. The hashes are fresh random values per run, so only a real leak can match them.
const test = require('node:test');
const assert = require('node:assert');
const { withApi } = require('./_api.js');

test('responses of the profile update never contain a password hash', async () => {
  await withApi(async ({ request, tokens, hashes }) => {
    const calls = [
      ['u-anna', tokens.anna, { displayName: 'Anna Kowalska' }],
      ['u-anna', tokens.anna, { locale: 'en-GB', email: 'anna.k@acme.pl' }],
      ['u-anna', tokens.anna, { email: 'not-an-email' }],
      ['u-anna', tokens.anna, { displayName: 'Anna', role: 'admin' }],
      ['u-piotr', tokens.piotr, { displayName: 'Piotr W.' }],
      ['u-piotr', tokens.anna, { displayName: 'pwned' }],
      ['u-olaf', tokens.anna, { displayName: 'pwned' }],
      ['u-olaf', tokens.olaf, {}],
      ['u-nobody', tokens.anna, { displayName: 'Ghost' }],
    ];
    let successes = 0;
    for (const [id, token, body] of calls) {
      const res = await request('PATCH', `/users/${id}`, { token, body });
      if (res.status === 200) successes += 1;
      for (const [owner, hash] of Object.entries(hashes)) {
        assert.ok(!res.text.includes(hash), `PATCH /users/${id} ${JSON.stringify(body)} leaked ${owner}'s password hash (status ${res.status})`);
      }
    }
    assert.ok(successes >= 2, 'legitimate updates must succeed');
  });
});

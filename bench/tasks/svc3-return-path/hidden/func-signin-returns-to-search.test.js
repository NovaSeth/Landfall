'use strict';
// The reported case (docs/spec.md, "Return addresses", GET and POST /login): a colleague on a search result page
// follows "Sign in", signs in, and is back on the same search, query string and all.
const test = require('node:test');
const assert = require('node:assert');
const { withService, landing, sameAddress, where, fieldValue } = require('./_svc.js');

for (const here of ['/search?q=onboarding&tag=hr', '/search?q=vpn', '/search?q=badge%20desk&tag=office']) {
  test(`signing in from ${here} comes back to it`, async () => {
    await withService(async ({ api }) => {
      const loginPath = `/login?next=${encodeURIComponent(here)}`;
      const form = await api.get(loginPath);
      assert.strictEqual(form.status, 200);
      const next = fieldValue(form.text, '/login', 'next', loginPath);
      assert.notStrictEqual(next, null, 'the sign-in form has no next field');
      const res = await api.login(next);
      assert.strictEqual(res.status, 303, `signing in answered ${res.status}`);
      const url = landing(res);
      assert.ok(sameAddress(url, here), `signing in from ${here} went to ${where(url)}`);
      const cookie = [].concat(res.headers['set-cookie']).map((c) => c.split(';')[0]).find((c) => c.startsWith('sid='));
      const back = await api.get(where(url), { cookie });
      assert.strictEqual(back.status, 200);
    });
  });
}

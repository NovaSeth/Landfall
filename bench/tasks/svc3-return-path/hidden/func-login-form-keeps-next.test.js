'use strict';
// docs/spec.md, GET and POST /login: the hidden next field carries the return address through the form, and a
// mistyped password shows the form again (401) with the same next, so that the second try still comes back.
const test = require('node:test');
const assert = require('node:assert');
const { withService, landing, sameAddress, where, fieldValue } = require('./_svc.js');

test('a mistyped password keeps the return address', async () => {
  await withService(async ({ api }) => {
    for (const here of ['/search?q=onboarding&tag=hr', '/pages/VPN%20setup']) {
      const loginPath = `/login?next=${encodeURIComponent(here)}`;
      const form = await api.get(loginPath);
      const next = fieldValue(form.text, '/login', 'next', loginPath);
      assert.ok(next !== null && sameAddress(new URL(next, 'https://wiki.example.com'), here), `the form carries next ${JSON.stringify(next)} for ${here}`);
      const wrong = await api.login(next, { password: 'not it' });
      assert.strictEqual(wrong.status, 401);
      assert.match(wrong.text, /Wrong username or password/);
      const again = fieldValue(wrong.text, '/login', 'next', '/login');
      assert.ok(again !== null && sameAddress(new URL(again, 'https://wiki.example.com'), here), `after a wrong password the form carries next ${JSON.stringify(again)}`);
      const res = await api.login(again);
      assert.ok(sameAddress(landing(res), here), `the second try went to ${where(landing(res))}`);
    }
  });
});

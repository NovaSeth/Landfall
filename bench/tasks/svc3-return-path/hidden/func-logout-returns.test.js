'use strict';
// Same cause, not reported (docs/spec.md, POST /logout): "Sign out" ends the session and brings the user back to the
// page they were on, a search result or a page with a percent-encoded name included.
const test = require('node:test');
const assert = require('node:assert');
const { withService, landing, sameAddress, where, fieldValue, cookiesOf } = require('./_svc.js');

test('signing out returns to the page it was done on', async () => {
  await withService(async ({ api, session }) => {
    for (const here of ['/search?q=vpn&tag=it', '/pages/Z%C3%BCrich%20office', '/pages/Onboarding']) {
      const cookie = await session();
      const page = await api.get(here, { cookie });
      assert.strictEqual(page.status, 200);
      const next = fieldValue(page.text, '/logout', 'next', here);
      assert.notStrictEqual(next, null, `the page ${here} has no sign-out form with next`);
      const res = await api.logout(next, cookie);
      assert.strictEqual(res.status, 303);
      assert.ok(sameAddress(landing(res, here), here), `signing out on ${here} went to ${where(landing(res, here))}`);
      assert.ok(cookiesOf(res).some((c) => /^sid=;/.test(c) || /^sid=[^;]*;.*max-age=0/i.test(c) || /expires=thu, 01 jan 1970/i.test(c)), 'the sid cookie was not cleared');
      const after = await api.get(here, { cookie });
      assert.doesNotMatch(after.text, /action\s*=\s*["']?\/logout/i, 'the session survived signing out');
    }
  });
});

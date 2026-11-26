'use strict';
// Same cause, not reported: links pasted into chat often carry the return address with plain letters instead of
// percent-encoding (/login?next=/pages/Łódź notes). That is still an address on the wiki (docs/spec.md, "Return
// addresses"); signing in, signing out and switching the language with it must work and come back to the page.
const test = require('node:test');
const assert = require('node:assert');
const { withService, landing, sameAddress, where } = require('./_svc.js');

const NEXTS = ['/pages/Łódź notes', '/pages/Zürich office', '/search?q=Zürich&tag=office', '/pages/VPN setup'];

test('return addresses written with plain letters work everywhere', async () => {
  await withService(async ({ api, session }) => {
    for (const next of NEXTS) {
      const login = await api.login(next);
      assert.strictEqual(login.status, 303, `signing in with next ${next} answered ${login.status}`);
      assert.ok(sameAddress(landing(login), next), `signing in with next ${next} went to ${where(landing(login))}`);
      const cookie = await session();
      const logout = await api.logout(next, cookie);
      assert.strictEqual(logout.status, 303, `signing out with next ${next} answered ${logout.status}`);
      assert.ok(sameAddress(landing(logout), next), `signing out with next ${next} went to ${where(landing(logout))}`);
      const language = await api.language('de', next);
      assert.strictEqual(language.status, 303, `switching the language with next ${next} answered ${language.status}`);
      assert.ok(sameAddress(landing(language), next), `switching the language with next ${next} went to ${where(landing(language))}`);
    }
  });
});

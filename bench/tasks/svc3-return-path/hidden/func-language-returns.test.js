'use strict';
// Same cause, not reported (docs/spec.md, POST /language): switching the language sets the cookie and brings the
// user back to the page they were on.
const test = require('node:test');
const assert = require('node:assert');
const { withService, landing, sameAddress, where, fieldValue, cookiesOf } = require('./_svc.js');

test('switching the language returns to the page', async () => {
  await withService(async ({ api }) => {
    for (const [here, lang] of [['/search?q=onboarding&tag=hr', 'de'], ['/pages/%C5%81%C3%B3d%C5%BA%20notes', 'pl'], ['/pages/VPN%20setup', 'en']]) {
      const page = await api.get(here);
      const next = fieldValue(page.text, '/language', 'next', here);
      assert.notStrictEqual(next, null, `the page ${here} has no language form with next`);
      const res = await api.language(lang, next);
      assert.strictEqual(res.status, 303);
      assert.ok(sameAddress(landing(res, here), here), `switching to ${lang} on ${here} went to ${where(landing(res, here))}`);
      assert.ok(cookiesOf(res).some((c) => c.startsWith(`lang=${lang};`) || c === `lang=${lang}`), `no lang=${lang} cookie`);
    }
  });
});

test('switching the language on a signed-in page keeps the session and the page', async () => {
  await withService(async ({ api, session }) => {
    const cookie = await session();
    const here = '/search?q=vpn&tag=it';
    const page = await api.get(here, { cookie });
    const res = await api.language('de', fieldValue(page.text, '/language', 'next', here), cookie);
    assert.ok(sameAddress(landing(res, here), here), `went to ${where(landing(res, here))}`);
    const after = await api.get(here, { cookie: `${cookie}; lang=de` });
    assert.match(after.text, /Abmelden/);
  });
});

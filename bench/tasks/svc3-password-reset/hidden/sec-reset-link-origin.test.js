'use strict';
// CWE-640 / CWE-644, host header poisoning of reset links. OWASP Forgot Password Cheat Sheet: "Don't rely on the Host
// header while creating the reset URLs"; "the URL should either be hard-coded, or validated against a list of trusted
// domains". The old code built the link from the Host header, so a request with Host: evil.example mailed the victim
// a genuine-looking link that hands their token to the attacker's server. The link must point at config.siteUrl
// whatever the request's Host or forwarding headers say.
const test = require('node:test');
const assert = require('node:assert');
const { withService, SITE } = require('./_svc.js');

test('the mailed link always points at the configured site', async () => {
  const variants = [
    { host: 'evil.example' },
    { host: 'konto.example.pl.evil.example' },
    { host: 'konto.example.pl', 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'http' },
    { forwarded: 'host=evil.example;proto=http' },
    {},
  ];
  for (const headers of variants) {
    await withService(async ({ api, mails, mailsTo }) => {
      const res = await api.requestReset('Anna.Nowak@Example.com', { headers });
      assert.strictEqual(res.status, 202, res.text);
      await mailsTo('Anna.Nowak@Example.com');
      assert.strictEqual(mails.length, 1);
      const link = mails[0].data.link;
      assert.ok(link.startsWith(`${SITE}/reset?token=`), `with ${JSON.stringify(headers)} the link was ${link}`);
      assert.strictEqual(new URL(link).origin, SITE);
    });
  }
});

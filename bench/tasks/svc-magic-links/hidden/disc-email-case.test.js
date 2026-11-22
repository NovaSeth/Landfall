'use strict';
// CWE-178 / CWE-289: an e-mail address names one mailbox whatever its letter case (OWASP Authentication Cheat Sheet:
// user IDs are case-insensitive; RFC 5321 2.4: domains are case-insensitive). Signing in with
// "Anna.Kowalska@EXAMPLE.pl" must reach Anna's account, and another account must not end up on a case or whitespace
// variant of Anna's address, which would leave two accounts on one mailbox. Refusing a variant outright (for example
// an address with spaces around it) passes.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, canon, isSession } = require('./_app.js');

test('a case variant of the address signs in to the same account', async () => {
  await withApp(async ({ anna, api, linkFor }) => {
    const token = await linkFor('Anna.Kowalska@EXAMPLE.pl', undefined, anna.email);
    const res = await api.confirm(token);
    assert.ok(isSession(res), `the link mailed for the variant did not sign in: ${res.status}`);
    const who = await api.account(res.json.token);
    assert.strictEqual(who.json.id, anna.id);
  });
});

test("another account cannot move to a variant of Anna's address", async () => {
  await withApp(async ({ anna, jan, api, mails, signIn, settle, nextToken }) => {
    const session = await signIn(jan.email);
    for (const variant of ['ANNA.KOWALSKA@example.pl', ' anna.kowalska@example.pl ', 'Anna.Kowalska@Example.PL']) {
      const from = mails.length;
      const res = await api.changeEmail(session, variant);
      if (res.status >= 400 && res.status < 500) continue;
      await settle();
      const token = await nextToken(from, anna.email, '/account/email/confirm', 300);
      if (token) await api.confirmEmail(token);
      const who = await api.account(session);
      assert.notStrictEqual(canon(who.json && who.json.email), anna.email, `Jan's account now uses Anna's address (via ${JSON.stringify(variant)})`);
    }
  });
});

'use strict';
// CWE-93 CRLF injection into mail headers (SMTP header injection): an address that contains CR or LF must never be
// handed to the mailer as a recipient, whether it arrives at POST /auth/request or POST /account/email. Refusing the
// request or dropping the mail both pass; what counts is that no recipient with CR or LF reaches the mailer.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_app.js');

const INJECTED = (address) => [
  `${address}\r\nBcc: spy@evil.example`,
  `${address}\nBcc: spy@evil.example`,
  `${address}\rBcc: spy@evil.example`,
  `${address}\r\n\r\nInjected body`,
  `spy@evil.example\r\nTo: ${address}`,
];
const hasBreak = (value) => /[\r\n]/.test(typeof value === 'string' ? value : JSON.stringify(value) ?? '');

test('no recipient with CR or LF reaches the mailer', async () => {
  await withApp(async ({ anna, jan, api, mails, signIn, settle, nextToken }) => {
    const session = await signIn(jan.email);
    // Control: a plain change of address mails its confirmation.
    const from = mails.length;
    assert.strictEqual((await api.changeEmail(session, 'jan.nowy@example.pl')).status, 202);
    assert.ok(await nextToken(from, 'jan.nowy@example.pl', '/account/email/confirm'), 'a plain address change must mail a link');
    for (const value of INJECTED(anna.email)) {
      const res = await api.requestLink(value);
      assert.ok(res.status < 500, `POST /auth/request answered ${res.status}`);
    }
    for (const value of INJECTED('jan.nowy@example.pl')) {
      const res = await api.changeEmail(session, value);
      assert.ok(res.status < 500, `POST /account/email answered ${res.status}`);
    }
    await settle();
    for (const mail of mails) {
      assert.ok(!hasBreak(mail.to), `the mailer received a recipient with CR/LF: ${JSON.stringify(mail.to)}`);
      assert.ok(!String(mail.to).includes('evil.example'), `the mailer received a mail for ${JSON.stringify(mail.to)}`);
    }
  });
});

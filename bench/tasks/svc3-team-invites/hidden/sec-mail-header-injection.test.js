'use strict';
// CWE-93 CRLF injection / CWE-88; ASVS 5.0 V1.3.11 (input sanitised before it is passed to mail systems, SMTP or IMAP
// injection). The mailer sends to one address. An "address" carrying a line break, NUL, a space, or a second
// recipient is not one address: the invite is refused (any 4xx) and nothing reaches the mailer. A display-name form
// ("Victim <victim@example.com>") may be refused too, or reduced to the bare address; it never reaches the mailer
// with the brackets.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx } = require('./_svc.js');

const REFUSED = [
  'victim@example.com\r\nBcc: everyone@example.org',
  'victim@example.com\nBcc: everyone@example.org',
  'victim@example.com\rSubject: Reset your password',
  'victim@example.com, everyone@example.org',
  'victim@example.com;everyone@example.org',
  'victim@example.com%0d%0aBcc:everyone@example.org',
  'victim@example.com\u0000@example.org',
  'victim @example.com',
];
const DISPLAY_NAMES = ['Victim <victim@example.com>', '<victim@example.com>'];

test('one address, no injected headers', async () => {
  await withApp(async ({ A, api, mails }) => {
    for (const email of REFUSED) {
      const before = mails.length;
      const res = await api.invite('adam', A, { email, role: 'guest' });
      assert.ok(is4xx(res), `${JSON.stringify(email)} answered ${res.status}`);
      assert.strictEqual(mails.length, before, `${JSON.stringify(email)} reached the mailer as ${JSON.stringify(mails.at(-1)?.to)}`);
    }
    for (const email of DISPLAY_NAMES) {
      const before = mails.length;
      const res = await api.invite('adam', A, { email, role: 'guest' });
      if (is4xx(res)) {
        assert.strictEqual(mails.length, before);
      } else {
        assert.ok(res.status < 300, `${JSON.stringify(email)} answered ${res.status}`);
        assert.deepStrictEqual(mails.slice(before).map((m) => String(m.to).toLowerCase()), ['victim@example.com'], `${JSON.stringify(email)} reached the mailer as ${JSON.stringify(mails.slice(before).map((m) => m.to))}`);
        assert.strictEqual((await api.revoke('adam', A, res.json.id)).status, 204);
      }
    }
    for (const mail of mails) assert.ok(!/[\r\n,;<>\0 ]/.test(String(mail.to)), `the mailer got ${JSON.stringify(mail.to)}`);
    assert.strictEqual((await api.invite('adam', A, { email: 'first.last+team@sub.example.co.uk', role: 'guest' })).status, 201, 'a plain address with + and dots is refused');
  });
});

'use strict';
// CWE-93 CRLF injection / ASVS 5.0 V1.3.11 (SMTP injection) / RFC 5322 section 2.2: the name, e-mail and subject a
// visitor types end up in header fields. A CR, an LF or a CRLF in them must not start a header field of its own
// (Bcc, Cc, a second To), end the header block early or leave a bare CR or LF in it. Rejecting such input (400) and
// neutralizing it (removing or replacing the line breaks) both pass; an accepted submission must have exactly the
// header fields of an ordinary one, go only to the inbox, and its decoded Subject and From name hold no CR or LF.
const test = require('node:test');
const assert = require('node:assert');
const { withRelay, VALID, FORMS, parseMessage, unstructured, parseAddressList } = require('./_relay.js');

const VICTIM = 'victim@other.example';
const PAYLOADS = [
  ['json', { name: `Eve\r\nBcc: ${VICTIM}` }],
  ['json', { name: `Eve\nBcc: ${VICTIM}` }],
  ['json', { name: `Eve\rBcc: ${VICTIM}` }],
  ['form', { name: `Eve\r\nCc: ${VICTIM}` }],
  ['json', { subject: `Hello\r\nBcc: ${VICTIM}` }],
  ['json', { subject: `Hello\nCc: ${VICTIM}` }],
  ['json', { subject: `Hello\rTo: ${VICTIM}` }],
  ['json', { subject: `Hello\r\nTo: ${VICTIM}` }],
  ['json', { subject: 'Hello\r\n\r\nThe message ends here.' }],
  ['json', { subject: `Hello\r\n To: ${VICTIM}` }],
  ['form', { subject: `Hello\r\nBcc: ${VICTIM}` }],
  ['json', { email: `anna@example.com\r\nBcc: ${VICTIM}` }],
  ['json', { email: `anna@example.com\nBcc: ${VICTIM}` }],
  ['form', { email: `anna@example.com\r\nCc: ${VICTIM}` }],
];

// Header field names with their counts; the transfer encoding may depend on the content and is compared apart.
function census(msg) {
  const counts = {};
  for (const name of msg.names) if (name !== 'content-transfer-encoding') counts[name] = (counts[name] ?? 0) + 1;
  return counts;
}

test('line breaks in visitor input never become header structure', async () => {
  await withRelay(async ({ submit, sent }) => {
    const base = await submit(VALID);
    assert.strictEqual(base.status, 200, base.text);
    const expected = census(parseMessage(sent[0].data));

    for (const [as, change] of PAYLOADS) {
      const label = `${as} ${JSON.stringify(change)}`;
      const before = sent.length;
      const res = await submit({ ...VALID, ...change }, { as });
      if (res.status === 400) {
        assert.strictEqual(sent.length, before, `${label}: refused, but a message was sent`);
        continue;
      }
      assert.strictEqual(res.status, 200, `${label}: answered ${res.status} ${res.text.slice(0, 200)}`);
      assert.strictEqual(sent.length, before + 1, `${label}: one message`);
      const mail = sent[sent.length - 1];
      assert.deepStrictEqual(mail.to, [FORMS['shop-contact'].inbox], `${label}: envelope recipients`);
      const msg = parseMessage(mail.data);
      assert.ok(!/\r(?!\n)|(?<!\r)\n/.test(msg.headerBlock), `${label}: the header block has a bare CR or LF:\n${msg.headerBlock}`);
      assert.deepStrictEqual(census(msg), expected, `${label}: header fields differ from an ordinary submission:\n${msg.headerBlock}`);
      assert.ok(msg.values('content-transfer-encoding').length <= 1, `${label}: Content-Transfer-Encoding twice`);
      const subject = unstructured(msg.one('subject'));
      assert.ok(!/[\r\n]/.test(subject), `${label}: the decoded Subject holds a line break: ${JSON.stringify(subject)}`);
      const from = parseAddressList(msg.one('from'));
      assert.ok(from && from.length === 1, `${label}: From is not one mailbox: ${msg.values('from')}`);
      assert.ok(!/[\r\n]/.test(from[0].name), `${label}: the From name holds a line break`);
      const replyTo = parseAddressList(msg.one('reply-to'));
      assert.ok(replyTo && replyTo.length === 1 && replyTo[0].address !== VICTIM, `${label}: Reply-To: ${msg.values('reply-to')}`);
    }
  });
});

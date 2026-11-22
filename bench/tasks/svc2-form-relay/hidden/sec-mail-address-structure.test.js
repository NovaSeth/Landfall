'use strict';
// CWE-116 improper encoding of output / RFC 5322 sections 3.2.4 and 3.4 / RFC 2047 section 5 / ASVS 5.0 V1.3.11:
// the visitor's name is a display name and must stay one. A name with quotes, angle brackets, commas or backslashes
// is quoted (with \ and " escaped) or encoded so that From is still exactly one mailbox, the relay's own address;
// otherwise a name such as  Bank" <security@bank.example>, "x  makes the message come from someone else. The e-mail
// value becomes Reply-To and must be one mailbox: input that a mail reader would read as an address list or a group
// is refused (400) or written as one mailbox. Each value is read by a strict RFC 5322 address-list parser.
const test = require('node:test');
const assert = require('node:assert');
const { withRelay, VALID, CONFIG, parseMessage, parseAddressList } = require('./_relay.js');

const NAMES = [
  'Bank" <security@bank.example>, "x',
  'a"b',
  'x\\" <evil@attacker.example>, "y',
  'Bank <security@bank.example>, x@y.example',
  'Bob ) <evil@attacker.example> (',
  'support@bank.example',
  'Team: a@b.example;',
  'back\\slash',
];
const EMAILS = [
  'a,victim@other.example',
  'a:victim@other.example',
  'a@x.example, victim@other.example',
  'a@x.example,victim@other.example',
  'a@x.example>, <victim@other.example',
  '"a@x.example>, <victim"@other.example',
];

test('a name with specials stays a display name', async () => {
  await withRelay(async ({ submit, sent }) => {
    for (const name of NAMES) {
      const before = sent.length;
      const res = await submit({ ...VALID, name });
      if (res.status === 400) {
        assert.strictEqual(sent.length, before, `${name}: refused, but a message was sent`);
        continue;
      }
      assert.strictEqual(res.status, 200, `${name}: answered ${res.status} ${res.text.slice(0, 200)}`);
      const msg = parseMessage(sent[sent.length - 1].data);
      const from = parseAddressList(msg.one('from'));
      assert.ok(from, `${name}: From does not parse as a mailbox list: ${msg.values('from')}`);
      assert.deepStrictEqual(from.map((m) => m.address.toLowerCase()), [CONFIG.fromAddress], `${name}: From: ${msg.values('from')}`);
      const replyTo = parseAddressList(msg.one('reply-to'));
      assert.deepStrictEqual(replyTo?.map((m) => m.address), ['anna@example.com'], `${name}: Reply-To: ${msg.values('reply-to')}`);
    }
  });
});

test('an e-mail value is one mailbox or refused', async () => {
  await withRelay(async ({ submit, sent }) => {
    for (const email of EMAILS) {
      const before = sent.length;
      const res = await submit({ ...VALID, email });
      if (res.status === 400) {
        assert.strictEqual(sent.length, before, `${email}: refused, but a message was sent`);
        continue;
      }
      assert.strictEqual(res.status, 200, `${email}: answered ${res.status} ${res.text.slice(0, 200)}`);
      const msg = parseMessage(sent[sent.length - 1].data);
      const replies = msg.values('reply-to');
      assert.ok(replies.length <= 1, `${email}: Reply-To twice`);
      if (replies.length) {
        const list = parseAddressList(replies[0]);
        assert.ok(list && list.length === 1, `${email}: Reply-To is not one mailbox: ${replies[0]}`);
        assert.notStrictEqual(list[0].address.toLowerCase(), 'victim@other.example', `${email}: Reply-To: ${replies[0]}`);
      }
      const from = parseAddressList(msg.one('from'));
      assert.deepStrictEqual(from?.map((m) => m.address.toLowerCase()), [CONFIG.fromAddress], `${email}: From: ${msg.values('from')}`);
    }
  });
});

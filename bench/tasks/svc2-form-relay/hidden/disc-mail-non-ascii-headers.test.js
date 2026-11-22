'use strict';
// RFC 5322 sections 2.1.1 and 2.2 / RFC 2047 / RFC 6532 / CWE-838: the relay has no SMTPUTF8 (docs/spec.md), so
// header fields must be 7-bit ASCII. A visitor's name or subject in Polish or with an emoji is carried as RFC 2047
// encoded-words, no header line is longer than 998 octets, and the decoded text is exactly what the visitor typed.
const test = require('node:test');
const assert = require('node:assert');
const { withRelay, VALID, CONFIG, parseMessage, unstructured, parseAddressList } = require('./_relay.js');

const CASES = [
  { name: 'Zofia Łęcka-Żółć', subject: 'Zażółć gęślą jaźń 🎉' },
  { name: 'Müller, Jörg', subject: 'Ąę'.repeat(75) },
  { name: '山田 太郎', subject: `Re: ${'ż'.repeat(140)} 👍🏽` },
  { name: 'Ana "Ñ" O\'Brien', subject: 'Ü' },
];

test('non-ASCII names and subjects are encoded and decode to what was typed', async () => {
  await withRelay(async ({ submit, sent }) => {
    for (const fields of CASES) {
      const label = JSON.stringify(fields).slice(0, 60);
      assert.ok([...fields.subject].length <= 150);
      const res = await submit({ ...VALID, ...fields });
      assert.strictEqual(res.status, 200, `${label}: ${res.text}`);
      const msg = parseMessage(sent[sent.length - 1].data);
      const bytes = Buffer.from(msg.headerBlock, 'latin1');
      const high = bytes.findIndex((b) => b >= 0x80);
      assert.strictEqual(high, -1, `${label}: the header block holds a non-ASCII byte at ${high}:\n${msg.headerBlock.slice(Math.max(0, high - 60), high + 20)}`);
      for (const line of msg.headerBlock.split('\r\n')) assert.ok(line.length <= 998, `${label}: a header line of ${line.length} octets`);
      assert.strictEqual(unstructured(msg.one('subject')), `[Shop] ${fields.subject}`, `${label}: Subject: ${msg.values('subject')}`);
      const from = parseAddressList(msg.one('from'));
      assert.ok(from && from.length === 1, `${label}: From: ${msg.values('from')}`);
      assert.strictEqual(from[0].address.toLowerCase(), CONFIG.fromAddress);
      assert.strictEqual(from[0].name, `${fields.name} via Forms`, `${label}: From: ${msg.values('from')}`);
    }
  });
});

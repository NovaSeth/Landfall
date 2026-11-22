'use strict';
// RFC 5322 sections 2.1.1 and 2.3, RFC 5321 sections 2.3.8 and 4.1.1.4, RFC 2045 sections 2.8 and 6.7, CWE-93: the
// message handed to the mailer is well formed whatever the visitor typed in the textarea. Every line break in it is
// CRLF (a bare LF or CR, as in "\n.\r\n", is what SMTP smuggling uses), no line is longer than 998 octets, and the
// body still decodes (by its Content-Transfer-Encoding) to the visitor's text with each line break as CRLF.
const test = require('node:test');
const assert = require('node:assert');
const { withRelay, VALID, parseMessage, decodeBody } = require('./_relay.js');

const words = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore. ';
const LONG = words.repeat(Math.ceil(6000 / words.length)).slice(0, 6000).trim();
const MESSAGES = [
  `Start\n${LONG}\nEnd`,
  'Unix line\nends only\nhere',
  'Old Mac\rline ends\rhere',
  'Smuggling\n.\r\nMAIL FROM:<x@evil.example>\r\nRCPT TO:<y@victim.example>\r\nDATA\r\nmore',
  'First\r\n.\r\nafter a dot line',
  'Mixed\r\nends\nand\rmore\r\n\r\nthe end',
  `Zażółć gęślą jaźń\n${'Żółw '.repeat(400)}koniec`,
];

// The visitor's text with its line breaks as CRLF. A lone CR may be read as a line break or dropped.
const expected = (text) => [text.replace(/\r\n|\r|\n/g, '\r\n'), text.replace(/\r(?!\n)/g, '').replace(/\r\n|\n/g, '\r\n')];

test('the body keeps CRLF line breaks, short lines and the text', async () => {
  await withRelay(async ({ submit, sent }) => {
    for (const message of MESSAGES) {
      const label = JSON.stringify(message.slice(0, 40));
      const res = await submit({ ...VALID, message });
      assert.strictEqual(res.status, 200, `${label}: ${res.text}`);
      const data = sent[sent.length - 1].data;
      const raw = parseMessage(data).raw;
      const bare = raw.search(/\r(?!\n)|(?<!\r)\n/);
      assert.strictEqual(bare, -1, `${label}: a bare CR or LF at octet ${bare}: ${JSON.stringify(raw.slice(Math.max(0, bare - 30), bare + 10))}`);
      const longest = Math.max(...raw.split('\r\n').map((line) => line.length));
      assert.ok(longest <= 998, `${label}: a line of ${longest} octets`);
      const body = decodeBody(parseMessage(data));
      assert.ok(expected(message).some((text) => body.includes(text)), `${label}: the decoded body does not hold the message:\n${JSON.stringify(body.slice(0, 300))}`);
    }
  });
});

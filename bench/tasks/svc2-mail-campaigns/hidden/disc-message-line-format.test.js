'use strict';
// RFC 5322 2.1.1 and 2.3 (lines end in CRLF, CR and LF never occur alone, at most 998 octets per line), RFC 2045
// section 6 (Content-Transfer-Encoding) and RFC 6152 (8BITMIME allows 8-bit octets but not longer lines): every message
// must be valid on the wire, and its body, decoded the way it declares (and as format=flowed per RFC 3676 when it says
// so), must be the rendered text. The body template has LF line breaks and a paragraph of 1500 non-ASCII characters.
const test = require('node:test');
const assert = require('node:assert');
const { withService, BASE_URL } = require('./_svc.js');
const { parse, bodyText, unsubscribeOf } = require('./_mail.js');

const PARAGRAPH = Array.from({ length: 40 }, (_, i) => `Zdanie ${i + 1}: zażółć gęślą jaźń.`).join(' ').padEnd(1500, '.');
const BODY = `Dear {{name}},\n\n${PARAGRAPH}\n\nBest regards,\nThe Acme team\nLeave: {{unsubscribeUrl}}`;
const people = [{ email: 'anna@example.com', name: 'Anna Nowak' }, { email: 'jan@example.com', name: 'Jan Kowalski', fields: { x: 'y' } }];

test('messages are valid on the wire and decode to the rendered text', async () => {
  await withService(async ({ listWith, runCampaign }) => {
    assert.strictEqual(PARAGRAPH.length, 1500);
    const listId = await listWith(people);
    const { calls } = await runCampaign(listId, 'Long letter for {{name}}', BODY);
    assert.strictEqual(calls.length, 2);
    for (const call of calls) {
      const data = call.data;
      const bareCr = data.search(/\r(?!\n)/);
      const bareLf = data.search(/(?<!\r)\n/);
      assert.strictEqual(bareCr, -1, `${call.to}: a CR without LF at ${bareCr}`);
      assert.strictEqual(bareLf, -1, `${call.to}: an LF without CR at ${bareLf}`);
      const long = data.split('\r\n').map((line) => Buffer.byteLength(line, 'utf8')).filter((n) => n > 998);
      assert.deepStrictEqual(long, [], `${call.to}: lines longer than 998 octets`);
      const msg = parse(data);
      const person = people.find((p) => p.email === call.to?.[0]);
      const { url } = unsubscribeOf(msg, BASE_URL);
      const expected = `Dear ${person.name},\n\n${PARAGRAPH}\n\nBest regards,\nThe Acme team\nLeave: ${url}`;
      assert.strictEqual(bodyText(msg).trimEnd(), expected, `${call.to}: the decoded body differs from the rendered text`);
    }
  });
});

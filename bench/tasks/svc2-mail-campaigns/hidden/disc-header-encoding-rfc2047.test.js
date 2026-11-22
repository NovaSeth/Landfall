'use strict';
// RFC 5322 2.2 (field bodies are US-ASCII), RFC 6532 (UTF-8 headers only with SMTPUTF8, which the relay does not
// offer) and RFC 2047 (encoded words in Subject and in a display name): non-ASCII subjects and names must reach the
// relay as ASCII and decode back to exactly the original text. The decoder here takes B and Q encodings, any charset,
// words folded over several lines and a text split over adjacent encoded words.
const test = require('node:test');
const assert = require('node:assert');
const { withService, FROM_NAME, FROM_ADDRESS } = require('./_svc.js');
const { parse, decodeWords, mailboxes } = require('./_mail.js');

const people = [
  { email: 'lukasz@example.com', name: 'Łukasz Żółwiński' },
  { email: 'zoe@example.com', name: 'Zoë Ångström-Ødegård 李小龍 😀' },
  { email: 'long@example.com', name: `${'Żaneta '.repeat(25)}Ź` },
];

test('non-ASCII subjects and display names are sent as ASCII encoded words', async () => {
  await withService(async ({ listWith, runCampaign }) => {
    const listId = await listWith(people);
    const { calls } = await runCampaign(listId, 'Zażółć gęślą jaźń: {{name}}', 'Dzień dobry {{name}}');
    assert.strictEqual(calls.length, people.length);
    for (const person of people) {
      const call = calls.find((c) => c.to?.[0] === person.email);
      const msg = parse(call.data);
      const head = Buffer.from(msg.head, 'utf8');
      const at = head.findIndex((b) => b >= 0x80);
      assert.strictEqual(at, -1, `${person.email}: the header has a non-ASCII byte at ${at}: ${JSON.stringify(head.subarray(Math.max(0, at - 30), at + 10).toString('utf8'))}`);
      assert.strictEqual(decodeWords(msg.header('subject') ?? ''), `Zażółć gęślą jaźń: ${person.name}`, `${person.email}: Subject ${msg.header('subject')}`);
      assert.deepStrictEqual(mailboxes(msg.header('to') ?? ''), [{ display: person.name, address: person.email }], `${person.email}: To ${msg.header('to')}`);
      assert.deepStrictEqual(mailboxes(msg.header('from') ?? ''), [{ display: FROM_NAME, address: FROM_ADDRESS }]);
    }
  });
});

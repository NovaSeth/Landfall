'use strict';
// CWE-1336 template injection / ASVS 5.0 V1.3.7, and ECMA-262 GetSubstitution: recipient data is put into a template
// literally and once. A name that looks like a placeholder is not expanded again (a chain of replace calls would turn
// "{{email}}" into the address and "{{unsubscribeUrl}}" into a working link), and the "$&", "$`", "$'" and "$1"
// patterns of String.prototype.replace do not apply to it. Checked in the sent messages and in the preview.
const test = require('node:test');
const assert = require('node:assert');
const { withService, htmlDecode } = require('./_svc.js');
const { parse, decodeWords, bodyText } = require('./_mail.js');

const people = [
  { email: 'u1@example.com', name: '{{unsubscribeUrl}}', fields: { code: '{{name}}' } },
  { email: 'u2@example.com', name: '{{email}}', fields: { code: '$1' } },
  { email: 'u3@example.com', name: "$&-$`-$'", fields: { code: '$$ and $<x>' } },
  { email: 'u4@example.com', name: '{{fields.code}}', fields: { code: '{{fields.code}}' } },
];
const expected = (p) => `Hello ${p.name}, your code is ${p.fields.code}.`;

test('values that look like placeholders or replacement patterns stay literal', async () => {
  await withService(async ({ acme, api, listWith, runCampaign }) => {
    const listId = await listWith(people);
    const { campaign, calls } = await runCampaign(listId, 'For {{name}}', 'Hello {{name}}, your code is {{fields.code}}.');
    for (const person of people) {
      const call = calls.find((c) => c.to?.[0] === person.email);
      assert.ok(call, `a message to ${person.email}`);
      const msg = parse(call.data);
      const body = bodyText(msg);
      assert.ok(body.includes(expected(person)), `${person.email}: the body reads ${JSON.stringify(body.split('\n')[0])}`);
      assert.strictEqual(decodeWords(msg.header('subject') ?? ''), `For ${person.name}`);
      const page = await api.preview(acme.key, campaign.id, person.email);
      assert.strictEqual(page.status, 200);
      const text = htmlDecode(page.text);
      assert.ok(text.includes(expected(person)), `${person.email}: the preview does not show ${JSON.stringify(expected(person))}`);
    }
  });
});

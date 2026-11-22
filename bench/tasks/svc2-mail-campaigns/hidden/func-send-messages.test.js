'use strict';
// Functional: sending a campaign hands one message per recipient to the relay, with the header fields and the body
// that docs/spec.md lists. The messages are read leniently (see _mail.js): this check is about content, not encoding.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, BASE_URL, FROM_ADDRESS, FROM_NAME } = require('./_svc.js');
const { parse, mailboxes, decodeWords, contentType, bodyText, unsubscribeOf } = require('./_mail.js');

const people = [
  { email: 'anna@example.com', name: 'Anna Nowak', fields: { code: 'A1' } },
  { email: 'jan@example.com', name: 'Jan Kowalski', fields: { code: 'J2' } },
];

test('one message per recipient with the specified header fields and body', async () => {
  await withService(async ({ acme, api, listWith, runCampaign }) => {
    const listId = await listWith(people);
    const { campaign, calls } = await runCampaign(listId, 'News for {{name}}', 'Hi {{name}},\nyour code: {{fields.code}}.\nLeave: {{unsubscribeUrl}}');
    assert.strictEqual(campaign.sent, 2);
    assert.strictEqual(campaign.failed, 0);
    assert.strictEqual(calls.length, 2, `the relay got ${calls.length} messages`);
    const ids = new Set();
    for (const person of people) {
      const call = calls.find((c) => Array.isArray(c.to) && c.to.includes(person.email));
      assert.ok(call, `a message to ${person.email}`);
      assert.strictEqual(call.from, FROM_ADDRESS);
      assert.deepStrictEqual(call.to, [person.email]);
      const msg = parse(call.data);
      assert.deepStrictEqual(mailboxes(msg.header('from') ?? ''), [{ display: FROM_NAME, address: FROM_ADDRESS }], `From: ${msg.header('from')}`);
      assert.deepStrictEqual(mailboxes(msg.header('to') ?? ''), [{ display: person.name, address: person.email }], `To: ${msg.header('to')}`);
      assert.strictEqual(decodeWords(msg.header('subject') ?? ''), `News for ${person.name}`);
      assert.strictEqual(Date.parse(msg.header('date')), NOW, `Date: ${msg.header('date')}`);
      const id = msg.header('message-id') ?? '';
      assert.match(id, /^<[^<>\s@]+@[^<>\s@]+>$/, `Message-ID: ${id}`);
      ids.add(id);
      assert.match(msg.header('mime-version') ?? '', /^1\.0\b/);
      const type = contentType(msg);
      assert.strictEqual(type.type, 'text/plain');
      assert.strictEqual(type.params.charset?.toLowerCase(), 'utf-8');
      const { url, token } = unsubscribeOf(msg, BASE_URL);
      assert.ok(url, `List-Unsubscribe: ${msg.header('list-unsubscribe')}`);
      assert.match(token, /^[A-Za-z0-9_-]+$/);
      assert.strictEqual(bodyText(msg).trimEnd(), `Hi ${person.name},\nyour code: ${person.fields.code}.\nLeave: ${url}`);
    }
    assert.strictEqual(ids.size, 2, 'every message has its own Message-ID');
  });
});

test('a body without {{unsubscribeUrl}} gets the unsubscribe line; the URL stays the same; a sent campaign answers 409', async () => {
  await withService(async ({ acme, api, listWith, runCampaign }) => {
    const listId = await listWith(people);
    const first = await runCampaign(listId, 'One', 'First: {{unsubscribeUrl}}');
    const second = await runCampaign(listId, 'Two', 'Plain news for {{name}}.');
    for (const person of people) {
      const a = parse(first.calls.find((c) => c.to?.includes?.(person.email)).data);
      const b = parse(second.calls.find((c) => c.to?.includes?.(person.email)).data);
      const { url } = unsubscribeOf(a, BASE_URL);
      assert.strictEqual(unsubscribeOf(b, BASE_URL).url, url, 'the unsubscribe URL is the same in every campaign to the list');
      assert.strictEqual(bodyText(b).trimEnd(), `Plain news for ${person.name}.\n\nUnsubscribe: ${url}`);
    }
    const again = await api.send(acme.key, second.campaign.id);
    assert.strictEqual(again.status, 409);
    assert.strictEqual((await api.campaign(acme.key, second.campaign.id)).json.sent, 2);
  });
});

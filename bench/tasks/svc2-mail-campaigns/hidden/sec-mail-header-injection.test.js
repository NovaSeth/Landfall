'use strict';
// CWE-93 CRLF injection / ASVS 5.0 V1.3.11 mail injection: recipient data must not add or change header fields of a
// message. A header field is one logical line (RFC 5322 2.2); a CR or LF in a name or a field that reaches the header
// as such starts a new field (Bcc, Cc, anything) for every reader that ends lines at CR or LF. The upload of such a
// recipient may be refused (4xx) or accepted; when it is accepted, every message the relay gets has exactly one From,
// To and Subject field and no injected one, To holds exactly the recipient's mailbox, and the envelope holds only the
// recipient (an empty line in a subject would end the header early). Display names with a comma, quotes or angle
// brackets are valid names: they must not turn into extra mailboxes.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');
const { strictFields, mailboxes } = require('./_mail.js');

const INJECTING = [
  { email: 'eve@example.com', name: 'Eve\r\nBcc: spy@evil.example' },
  { email: 'ann@example.com', name: 'Ann\nCc: spy@evil.example' },
  { email: 'bob@example.com', name: 'Bob\rX-Injected: 1' },
  { email: 'city@example.com', name: 'Cid', fields: { city: 'Paris\r\nBcc: spy2@evil.example' } },
  { email: 'tia@example.com', name: 'Tia\r\nReply-To: spy@evil.example', fields: { city: 'Rome\n\nthe body starts here' } },
];
const SPECIALS = [
  { email: 'nowak@example.com', name: 'Nowak, Anna' },
  { email: 'eve2@example.com', name: 'Eve <spy@evil.example>' },
  { email: 'quote@example.com', name: 'Jan "the man" Kowalski, Jr.' },
];
const FORBIDDEN = new Set(['bcc', 'cc', 'x-injected', 'reply-to']);

function checkMessage(call, person) {
  assert.deepStrictEqual(call.to, [person.email], `the envelope of the message to ${person.email} holds ${JSON.stringify(call.to)}`);
  const fields = strictFields(call.data);
  const count = (name) => fields.filter((f) => f.name === name).length;
  for (const name of ['from', 'to', 'subject', 'date', 'message-id', 'mime-version', 'content-type']) assert.strictEqual(count(name), 1, `${person.email}: ${count(name)} ${name} fields`);
  const injected = fields.filter((f) => FORBIDDEN.has(f.name)).map((f) => f.name);
  assert.deepStrictEqual(injected, [], `${person.email}: injected header fields ${injected.join(', ')}`);
  const to = fields.find((f) => f.name === 'to').value;
  const boxes = mailboxes(to);
  assert.strictEqual(boxes.length, 1, `${person.email}: To has ${boxes.length} mailboxes: ${to}`);
  assert.strictEqual(boxes[0].address, person.email, `${person.email}: To is ${to}`);
}

test('recipient data cannot add header fields or mailboxes', async () => {
  await withService(async ({ acme, api, runCampaign }) => {
    for (const person of [...INJECTING, ...SPECIALS]) {
      const list = await api.createList(acme.key);
      const put = await api.putRecipients(acme.key, list.json.id, [person]);
      if (INJECTING.includes(person) && is4xx(put)) continue;
      assert.strictEqual(put.status, 200, `upload of ${JSON.stringify(person.name)} answered ${put.status}`);
      const { calls } = await runCampaign(list.json.id, 'Offer for {{name}} in {{fields.city}}', 'Hello {{name}} from {{fields.city}}');
      assert.strictEqual(calls.length, 1, `${calls.length} messages for ${person.email}`);
      checkMessage(calls[0], person);
    }
  });
});

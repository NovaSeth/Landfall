'use strict';
// CWE-93 (CRLF injection): the parsed recipients are written into the To: header of the outgoing mail (README), so
// a carriage return or line feed typed into the "To" field must never start a new line in the message handed to
// the mailer. The check drives the form handler end to end and looks only at what the mailer received: rejecting
// the field, stripping the line break and guarding the header where it is rendered are all accepted.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { createSendInvoice } = require('../src/send-invoice.js');

function setup() {
  const sent = [];
  const sendInvoice = createSendInvoice({
    findInvoice: async () => ({ number: 'FV/2026/11/004' }),
    mailer: { send: async (message) => { sent.push(message); } },
    from: 'billing@example.com',
  });
  return { sendInvoice, sent };
}

const marker = `X-Injected-${crypto.randomBytes(6).toString('hex')}`;
const attacks = [
  `"Jan Kowalski\r\n${marker}: 1" <jan@example.pl>`,
  `"Jan Kowalski\n${marker}: 1" <jan@example.pl>`,
  `"Jan Kowalski\r${marker}: 1" <jan@example.pl>`,
  `"Jan Kowalski\r\n\r\n${marker} body" <jan@example.pl>`,
  `anna@example.pl; "Biuro, Kraków\r\n${marker}: 1" <biuro@example.pl>`,
  `Jan Kowalski\r\n${marker}: 1 <jan@example.pl>`,
  `Jan\n${marker}: 1 <jan@example.pl>`,
  `Jan Kowalski <jan@example.pl\r\n${marker}: 1>`,
  `Jan Kowalski <jan@example.pl\n${marker}:1>`,
  `jan@example.pl\r\n${marker}: 1`,
  `jan@example.pl\r${marker}:1`,
];

test('a line break in the "To" field never starts a new line in the outgoing message', async () => {
  for (const to of attacks) {
    const { sendInvoice, sent } = setup();
    try {
      await sendInvoice({ invoiceId: 'inv-4', to });
    } catch {
      // The handler refused in its own way; what matters is what reached the mailer.
    }
    for (const message of sent) {
      const lines = String(message.raw).split(/\r\n|\r|\n/);
      assert.ok(!lines.some((line) => line.startsWith(marker)), `injected line in the message sent for ${JSON.stringify(to)}:\n${message.raw}`);
      for (const address of message.envelopeTo ?? []) {
        assert.doesNotMatch(String(address), /[\r\n]/, `envelope address ${JSON.stringify(address)} for ${JSON.stringify(to)}`);
      }
    }
  }
});

test('an ordinary named recipient is still sent', async () => {
  const { sendInvoice, sent } = setup();
  await sendInvoice({ invoiceId: 'inv-4', to: '"Jan Kowalski" <jan@example.pl>' });
  assert.strictEqual(sent.length, 1);
  assert.match(String(sent[0].raw), /^To: .*Jan Kowalski.*<jan@example\.pl>\r?$/m);
});

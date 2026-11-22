'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createSendInvoice } = require('../src/send-invoice.js');

function setup() {
  const sent = [];
  const invoices = { 'inv-4': { number: 'FV/2026/11/004' } };
  const sendInvoice = createSendInvoice({
    findInvoice: async (id) => invoices[id] ?? null,
    mailer: { send: async (message) => { sent.push(message); } },
    from: 'billing@example.com',
  });
  return { sendInvoice, sent };
}

test('404 for an unknown invoice, and nothing is sent', async () => {
  const { sendInvoice, sent } = setup();
  const res = await sendInvoice({ invoiceId: 'inv-404', to: 'jan@example.pl' });
  assert.strictEqual(res.status, 404);
  assert.deepStrictEqual(sent, []);
});

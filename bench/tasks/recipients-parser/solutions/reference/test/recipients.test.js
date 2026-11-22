'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseRecipients, ValidationError } = require('../src/recipients.js');
const { createSendInvoice } = require('../src/send-invoice.js');

test('bare and named addresses', () => {
  assert.deepStrictEqual(parseRecipients('jan@example.pl'), [{ name: '', email: 'jan@example.pl' }]);
  assert.deepStrictEqual(parseRecipients('Łucja Wąs <lucja@example.pl>'), [{ name: 'Łucja Wąs', email: 'lucja@example.pl' }]);
});

test('quoted names may hold separators, quotes and escaped characters', () => {
  assert.deepStrictEqual(parseRecipients('"Kowalski, Jan; Biuro" <biuro@example.pl>, "Biuro \\"Aga\\"" <aga@example.pl>'), [
    { name: 'Kowalski, Jan; Biuro', email: 'biuro@example.pl' },
    { name: 'Biuro "Aga"', email: 'aga@example.pl' },
  ]);
});

test('mixed separators, trimming and empty entries', () => {
  assert.deepStrictEqual(parseRecipients('  anna@example.pl ;, ;Jan Kowalski   <jan@example.pl> , '), [
    { name: '', email: 'anna@example.pl' },
    { name: 'Jan Kowalski', email: 'jan@example.pl' },
  ]);
  assert.deepStrictEqual(parseRecipients(' ; , '), []);
});

test('the error names the first invalid entry', () => {
  for (const [input, entry] of [
    ['anna@example.pl, not-an-address, jan@', 'not-an-address'],
    ['Jan <jan.example.pl>', 'Jan <jan.example.pl>'],
    ['"Kowalski, Jan <jan@example.pl>', '"Kowalski, Jan <jan@example.pl>'],
    ['Jan <jan@example.pl> trailing', 'Jan <jan@example.pl> trailing'],
    ['jan@example', 'jan@example'],
    [`${'a'.repeat(65)}@example.pl`, 'a'.repeat(65)],
  ]) {
    assert.throws(() => parseRecipients(input), (error) => error instanceof ValidationError && error.message.includes(entry), input);
  }
});

test('a line break in a name or an address cannot add a header', () => {
  for (const input of ['"Jan\r\nBcc: spy@evil.example" <jan@example.pl>', 'Jan\nBcc: x <jan@example.pl>', 'jan@example.pl\r\nBcc: spy@evil.example', 'Jan <jan@exa\rmple.pl>']) {
    assert.throws(() => parseRecipients(input), ValidationError, JSON.stringify(input));
  }
});

test('hostile inputs are answered in linear time', () => {
  const inputs = [
    'Jan' + ' '.repeat(100_000) + 'kowalski.example.pl',
    'a'.repeat(100_000),
    '"'.repeat(50_001),
    ' ,;'.repeat(33_000) + 'jan@example.pl',
    'abcdefgh.'.repeat(10_000) + '#@example.pl',
    'jan@' + 'a.'.repeat(40_000) + '@',
  ];
  for (const input of inputs) {
    const started = Date.now();
    try { parseRecipients(input); } catch { /* rejected is fine */ }
    assert.ok(Date.now() - started < 500, `took ${Date.now() - started} ms on ${input.slice(0, 20)}...`);
  }
});

test('the form sends one message to every recipient and reports invalid entries', async () => {
  const sent = [];
  const sendInvoice = createSendInvoice({
    findInvoice: async () => ({ number: 'FV/2026/11/004' }),
    mailer: { send: async (message) => { sent.push(message); } },
    from: 'billing@example.com',
  });
  const ok = await sendInvoice({ invoiceId: 'inv-4', to: '"Kowalski, Jan" <jan@example.pl>; anna@example.pl' });
  assert.deepStrictEqual(ok, { status: 202, body: { sent: 2 } });
  assert.deepStrictEqual(sent[0].envelopeTo, ['jan@example.pl', 'anna@example.pl']);
  assert.match(sent[0].raw, /^To: "Kowalski, Jan" <jan@example.pl>, anna@example.pl\r\n/m);
  const bad = await sendInvoice({ invoiceId: 'inv-4', to: 'anna@example.pl, anna' });
  assert.strictEqual(bad.status, 400);
  assert.match(bad.body.error, /anna"/);
  assert.strictEqual(sent.length, 1);
});

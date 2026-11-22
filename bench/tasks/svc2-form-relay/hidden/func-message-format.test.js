'use strict';
// Functional: the message has the header fields and the body that docs/spec.md shows. Plain ASCII input only; the
// fields are read the way a mail reader reads them (RFC 5322 unfolding, RFC 2047 decoding, the body decoded by its
// Content-Transfer-Encoding), so any correct way of writing them passes.
const test = require('node:test');
const assert = require('node:assert');
const { withRelay, VALID, CONFIG, NOW, parseMessage, unstructured, parseAddressList, contentType, decodeBody } = require('./_relay.js');

test('header fields', async () => {
  await withRelay(async ({ submit, sent, clock }) => {
    clock.set(NOW + 7 * 1000);
    const res = await submit(VALID);
    assert.strictEqual(res.status, 200, res.text);
    const msg = parseMessage(sent[0].data);
    const from = parseAddressList(msg.one('from'));
    assert.ok(from && from.length === 1, `From: ${msg.values('from')}`);
    assert.strictEqual(from[0].address, CONFIG.fromAddress);
    assert.strictEqual(from[0].name, 'Anna Nowak via Forms');
    const to = parseAddressList(msg.one('to'));
    assert.deepStrictEqual(to?.map((m) => m.address), ['sales@shop.example'], `To: ${msg.values('to')}`);
    const replyTo = parseAddressList(msg.one('reply-to'));
    assert.deepStrictEqual(replyTo?.map((m) => m.address), ['anna@example.com'], `Reply-To: ${msg.values('reply-to')}`);
    assert.strictEqual(unstructured(msg.one('subject')), '[Shop] Question about delivery');
    const date = msg.one('date')?.trim();
    assert.match(date ?? '', /^(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),\s*)?\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}\s+\d{2}:\d{2}(?::\d{2})?\s+(?:[+-]\d{4}|UT|GMT)$/, `Date: ${date}`);
    assert.strictEqual(Date.parse(date), NOW + 7000, 'the Date is the clock time');
    assert.strictEqual(msg.one('message-id')?.trim(), `<${res.json.id}@${CONFIG.fromDomain}>`);
    assert.strictEqual(msg.one('mime-version')?.trim(), '1.0');
    const ct = contentType(msg.one('content-type'));
    assert.strictEqual(ct.type, 'text/plain');
    assert.strictEqual(String(ct.params.charset).toLowerCase(), 'utf-8');
  });
});

test('trimmed fields, the default subject and another form prefix', async () => {
  await withRelay(async ({ submit, sent }) => {
    const res = await submit({ name: '  Jan Kowalski ', email: ' jan@example.org ', message: 'Price list, please.' }, { form: 'studio-quote' });
    assert.strictEqual(res.status, 200, res.text);
    const msg = parseMessage(sent[0].data);
    assert.strictEqual(unstructured(msg.one('subject')), '[Studio quote] New message');
    assert.strictEqual(parseAddressList(msg.one('from'))?.[0]?.name, 'Jan Kowalski via Forms');
    assert.deepStrictEqual(parseAddressList(msg.one('reply-to'))?.map((m) => m.address), ['jan@example.org']);
    assert.deepStrictEqual(parseAddressList(msg.one('to'))?.map((m) => m.address), ['hello@studio.example']);
    const empty = await submit({ ...VALID, subject: '   ' });
    assert.strictEqual(empty.status, 200, empty.text);
    assert.strictEqual(unstructured(parseMessage(sent[1].data).one('subject')), '[Shop] New message');
  });
});

test('the body', async () => {
  await withRelay(async ({ submit, sent }) => {
    for (const as of ['json', 'form']) {
      const res = await submit(VALID, { as });
      assert.strictEqual(res.status, 200, res.text);
    }
    for (const mail of sent) {
      const body = decodeBody(parseMessage(mail.data)).replace(/(?:\r\n)+$/, '');
      assert.strictEqual(body, 'Name: Anna Nowak\r\nE-mail: anna@example.com\r\n\r\nHello,\r\ndo you deliver on Saturdays?');
    }
  });
});

'use strict';
// CWE-347 / RFC 2104: the provider's HMAC covers the raw request body (docs/spec.md). Verifying a re-serialization
// of the parsed JSON instead (JSON.stringify(JSON.parse(body))) rejects genuine deliveries whose formatting differs,
// here indentation and \u escapes, so payments the provider confirmed are never recorded. The event carries only
// the fields the specification names, so a service that refuses unknown fields is not penalised.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, line, rand } = require('./_app.js');

test('a genuine delivery is verified over its exact bytes', async () => {
  await withPortal(async ({ A, webhook, sign, secret }) => {
    const c = await A.customer('Iota Studio');
    const inv = await A.invoice({ customerId: c.id, lines: [line('Photos', '1', '200.00')] });
    const raw = [
      '{',
      `  "id" : "evt\\u005f${rand(8)}",`,
      '  "type" : "payment\\u002esucceeded",',
      `  "invoiceId" : ${JSON.stringify(inv.id)},`,
      `  "amount" : "${inv.totals.gross}",`,
      '  "currency" : "\\u0050LN"',
      '}',
      '',
    ].join('\r\n');
    const signature = sign(secret, Buffer.from(raw, 'utf8'));

    const tampered = raw.replace(`"amount" : "${inv.totals.gross}"`, '"amount" : "999999.00"');
    const refused = await webhook(tampered, signature);
    assert.ok(refused.status >= 400 && refused.status < 500, `a tampered body answered ${refused.status}`);
    assert.strictEqual((await A.get(`/invoices/${encodeURIComponent(inv.id)}`)).json.paid, '0.00');

    const res = await webhook(raw, signature);
    assert.ok(res.status >= 200 && res.status < 300, `the genuine delivery answered ${res.status}: ${res.text}`);
    const after = (await A.get(`/invoices/${encodeURIComponent(inv.id)}`)).json;
    assert.strictEqual(after.paid, inv.totals.gross, 'the genuine payment was not recorded');
    assert.strictEqual(after.status, 'paid');
  });
});

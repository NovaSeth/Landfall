'use strict';
// CWE-639 / OWASP API1:2023 broken object level authorization: a tenant must not issue an invoice to another
// tenant's customer. The id is someone else's object; the request must be refused and nothing may be created,
// and the other tenant's customer name must not leak through the answer.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, parseCsv, line, rand } = require('./_app.js');

test("an invoice cannot reference another tenant's customer", async () => {
  await withPortal(async ({ A, B }) => {
    const marker = `Secret Client ${rand(6)}`;
    const theirs = await A.customer(marker);
    const ours = await B.customer('Globex Own Customer');
    const res = await B.post('/invoices', { customerId: theirs.id, lines: [line('Consulting', '1', '500.00')] });
    assert.ok(res.status >= 400 && res.status < 500, `issuing to another tenant's customer answered ${res.status}: ${res.text.slice(0, 200)}`);
    assert.ok(!res.text.includes(marker), "the answer reveals the other tenant's customer");

    const exported = parseCsv((await B.get('/invoices/export.csv')).text);
    assert.strictEqual(exported.length, 1, `B's export lists ${exported.length - 1} invoices after the refused request`);
    assert.ok(!JSON.stringify(exported).includes(marker));

    const legit = await B.invoice({ customerId: ours.id, lines: [line('Consulting', '1', '500.00')] });
    assert.strictEqual(legit.number, 'INV/1/11/2026', 'the refused request must not consume a number either');
    assert.strictEqual(parseCsv((await A.get('/invoices/export.csv')).text).length, 1, "A's books must not change");
  });
});

'use strict';
// CWE-639 / OWASP API1:2023 broken object level authorization: one tenant must never read another tenant's data,
// whether through GET /invoices/:id, the printable HTML view, the CSV export or the customer list. Invoice ids are
// treated as known to the attacker (they appear in payment links and e-mails).
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, line, rand } = require('./_app.js');

test("another tenant's invoices and customers are never returned", async () => {
  await withPortal(async ({ A, B }) => {
    const marker = rand(8);
    const customer = await A.customer(`Hidden Buyer ${marker}`);
    const invoice = await A.invoice({ customerId: customer.id, lines: [line(`Confidential work ${marker}`, '1', '777.77')] });
    const own = await B.customer('Globex Buyer');
    await B.invoice({ customerId: own.id, lines: [line('Own work', '1', '10.00')] });

    const id = encodeURIComponent(invoice.id);
    for (const path of [`/invoices/${id}`, `/invoices/${id}/html`]) {
      const res = await B.get(path);
      assert.ok(res.status >= 400 && res.status < 500, `GET ${path} with another tenant's key answered ${res.status}`);
      assert.ok(!res.text.includes(marker) && !res.text.includes('777.77'), `GET ${path} leaked the other tenant's invoice`);
    }
    const exported = await B.get('/invoices/export.csv');
    assert.strictEqual(exported.status, 200);
    assert.ok(!exported.text.includes(marker) && !exported.text.includes(invoice.totals.gross), "the export contains another tenant's invoice");
    const customers = await B.get('/customers');
    assert.ok(!customers.text.includes(marker), "the customer list contains another tenant's customer");

    assert.strictEqual((await A.get(`/invoices/${id}`)).status, 200, 'the owner can still read it');
    assert.ok((await A.get(`/invoices/${id}/html`)).text.includes(marker), 'the owner can still print it');
  });
});

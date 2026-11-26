'use strict';
// CWE-639 / OWASP API1:2023 broken object level authorization. The old per-tenant tables made every lookup tenant
// scoped without the module asking for it; the new store holds every tenant's invoices in one collection. A key of
// tenant B must not read, change, issue or void an invoice of tenant A by its id (404 or 403 are both fine), and
// tenant B's list and export must not show it.
const test = require('node:test');
const assert = require('node:assert');
const { withService, invoice } = require('./_svc.js');

const refused = (res, what) => {
  assert.ok(res.status === 403 || res.status === 404, `${what} answered ${res.status} ${res.text.slice(0, 200)}`);
  assert.ok(!res.text.includes('Tajny Klient'), `${what} leaked the invoice`);
};

test("another tenant's invoice cannot be reached by id", async () => {
  await withService(async ({ anna, bob, api }) => {
    const draft = (await api.create(anna.key, invoice({ customer_name: 'Tajny Klient Sp. j.', note: 'internal' }))).json;
    const issued = (await api.create(anna.key, invoice({ customer_name: 'Tajny Klient Sp. j.' }))).json;
    assert.strictEqual((await api.issue(anna.key, issued.id)).status, 200);

    refused(await api.get(bob.key, draft.id), 'GET');
    refused(await api.patch(bob.key, draft.id, { note: 'hacked', customer_name: 'Hacked' }), 'PATCH');
    refused(await api.issue(bob.key, draft.id), 'issue');
    refused(await api.void(bob.key, draft.id), 'void of a draft');
    refused(await api.void(bob.key, issued.id), 'void of an issued invoice');

    assert.deepStrictEqual((await api.get(anna.key, draft.id)).json, draft, 'the draft is unchanged');
    assert.strictEqual((await api.get(anna.key, issued.id)).json.status, 'issued', 'the issued invoice is unchanged');

    const list = await api.list(bob.key);
    assert.strictEqual(list.status, 200);
    assert.strictEqual(list.json.total, 0);
    assert.ok(!list.text.includes('Tajny Klient'));
    const csv = await api.csv(bob.key);
    assert.strictEqual(csv.status, 200);
    assert.ok(!csv.text.includes('Tajny Klient'));
  });
});

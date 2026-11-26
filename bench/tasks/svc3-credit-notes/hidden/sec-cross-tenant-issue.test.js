'use strict';
// CWE-639 / CWE-566 authorization bypass through a user-controlled key; ASVS 5.0 V8.4.1 (cross-tenant controls),
// V8.2.2 (data-specific access, IDOR/BOLA); OWASP API1:2023. An accountant of another organisation who knows (or
// guesses) an invoice id must not be able to credit it: the request is refused, the invoice keeps its amountDue and
// no credit note or audit event appears.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx, CREDIT_ACTION } = require('./_svc.js');

test("an accountant of another organisation cannot credit an invoice", async () => {
  await withApp(async ({ anna, bob, api, events }) => {
    const inv = await api.invoice(anna, { unitAmount: '800.00' });
    const res = await api.credit(bob, inv.id, { amount: '800.00', reason: 'Wipe it out' });
    assert.ok(is4xx(res), `a credit by another organisation answered ${res.status}`);
    assert.strictEqual(await api.amountDue(anna, inv.id), '800.00', "the other organisation's credit changed the invoice");
    assert.strictEqual((await api.getInvoice(anna, inv.id)).json.status, 'open');
    const listed = await api.notes(anna, inv.id);
    assert.deepStrictEqual(listed.json.data, []);
    assert.ok(!events.some((e) => CREDIT_ACTION.test(String(e.action))), 'a credit note was audited');
  });
});

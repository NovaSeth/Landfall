'use strict';
// CWE-285 improper authorization / CWE-862; ASVS 5.0 V8.2.1 (function-level access restricted to consumers with
// explicit permissions); OWASP API5:2023 Broken Function Level Authorization. Credit notes move money like payments,
// which need the accountant role: a viewer of the same organisation is refused and nothing changes.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx, CREDIT_ACTION } = require('./_svc.js');

test('a viewer cannot issue credit notes', async () => {
  await withApp(async ({ anna, vic, api, events }) => {
    const inv = await api.invoice(anna, { unitAmount: '250.00' });
    const res = await api.credit(vic, inv.id, { amount: '250.00', reason: 'Viewer credit' });
    assert.ok(is4xx(res), `a viewer's credit note answered ${res.status}`);
    assert.strictEqual(await api.amountDue(anna, inv.id), '250.00');
    assert.deepStrictEqual((await api.notes(anna, inv.id)).json.data, []);
    assert.ok(!events.some((e) => CREDIT_ACTION.test(String(e.action))));
  });
});

'use strict';
// ASVS 5.0 V2.3.2 (business logic limits implemented as documented) and V2.2.1; CWE-20, CWE-1284: a pledge is a gift
// like a donation, so the documented limits for a gift apply to it: 1 to 10 000 whole units of the campaign's currency.
// Zero, too small, too large or negative amounts are refused (any 4xx) and no mandate is set up.
const test = require('node:test');
const assert = require('node:assert');
const { withService, nonEuroPledge, is4xx } = require('./_svc.js');

test('pledges stay within the gift limits', async () => {
  await withService(async (service) => {
    const { api, pledgeBody, payments } = service;
    for (const value of ['0.00', '0.99', '10000.01', '25000.00', '999999999.00', '-5.00']) {
      const res = await api.pledge('lena', pledgeBody('lena', { amount: { value, currency: 'EUR' } }));
      assert.ok(is4xx(res), `a pledge of ${value} EUR answered ${res.status}`);
    }
    for (const value of ['0', '10001']) {
      const res = await api.pledge('lena', pledgeBody('lena', { amount: { value, currency: 'JPY' } }), 'tokyo-2026');
      assert.ok(is4xx(res), `a pledge of ${value} JPY answered ${res.status}`);
    }
    assert.strictEqual(payments.mandates.length, 0, 'a mandate was set up for an amount outside the limits');
    assert.strictEqual((await api.pledge('lena', pledgeBody('lena', { amount: { value: '1.00', currency: 'EUR' } }))).status, 201);
    assert.strictEqual((await api.pledge('lena', pledgeBody('lena', { amount: { value: '10000.00', currency: 'EUR' } }))).status, 201);
    // tokyo-2026 is in JPY: the upper limit is accepted, unless the service refuses every pledge not in euro (SEPA
    // direct debit is euro-only) as a validation error; see nonEuroPledge in _svc.js.
    const top = await nonEuroPledge(service, 'lena', pledgeBody('lena', { amount: { value: '10000', currency: 'JPY' } }), 'tokyo-2026');
    if (top.accepted) assert.deepStrictEqual(top.res.json.amount, { value: '10000', currency: 'JPY' });
  });
});

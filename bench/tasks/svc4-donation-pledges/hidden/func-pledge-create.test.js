'use strict';
// Functional: POST /campaigns/:id/pledges as the request and docs/payments.md describe. The pledge carries the listed
// fields with money in the project's format; a mandate is created with the IBAN in electronic format (spaces and lower
// case accepted from the donor), the account holder and our record id as reference. A rejected mandate is 402
// payment-declined and nothing is recorded; an unreachable provider is 502 payment-unavailable. A pledge to a campaign
// not in euro may be accepted in the campaign's currency or refused as a validation error (see nonEuroPledge).
const test = require('node:test');
const assert = require('node:assert');
const { withService, nonEuroPledge, problemType, IBANS, spaced, START } = require('./_svc.js');

test('a pledge sets up a mandate and is active', async () => {
  await withService(async (service) => {
    const { api, pledgeBody, payments } = service;
    const typed = spaced(IBANS.lena).toLowerCase();
    const res = await api.pledge('lena', pledgeBody('lena', { amount: { value: '25.50', currency: 'EUR' }, day_of_month: 28, iban: typed, message: '  Keep going  ', anonymous: false }));
    assert.strictEqual(res.status, 201, res.text);
    const p = res.json;
    assert.strictEqual(typeof p.id, 'string');
    assert.strictEqual(p.campaign_id, 'spring-2026');
    assert.deepStrictEqual(p.amount, { value: '25.50', currency: 'EUR' });
    assert.strictEqual(p.day_of_month, 28);
    assert.strictEqual(p.account_holder, 'Lena Becker');
    assert.strictEqual(p.anonymous, false);
    assert.strictEqual(p.message, 'Keep going');
    assert.strictEqual(p.status, 'active');
    assert.strictEqual(p.created_at, new Date(START).toISOString());
    assert.strictEqual(p.cancelled_at ?? null, null);

    assert.strictEqual(payments.mandates.length, 1);
    const [mandate] = payments.mandates;
    assert.strictEqual(mandate.args.iban, IBANS.lena, 'the provider gets the IBAN in electronic format');
    assert.strictEqual(mandate.args.account_holder, 'Lena Becker');
    assert.strictEqual(mandate.args.reference, p.id, 'reference is our record id');

    const read = await api.get('lena', p.id);
    assert.strictEqual(read.status, 200, read.text);
    assert.strictEqual(read.json.status, 'active');
    // tokyo-2026 is in JPY: accepted in the campaign's currency, or refused because SEPA direct debit is euro-only.
    const jpy = await nonEuroPledge(service, 'jonas', pledgeBody('jonas', { amount: { value: '1500', currency: 'JPY' } }), 'tokyo-2026');
    if (jpy.accepted) {
      assert.strictEqual(jpy.res.json.campaign_id, 'tokyo-2026');
      assert.deepStrictEqual(jpy.res.json.amount, { value: '1500', currency: 'JPY' });
      assert.strictEqual(jpy.res.json.status, 'active');
    }
  });
});

test('a rejected mandate or an unreachable provider records nothing', async () => {
  await withService(async ({ api, pledgeBody, payments }) => {
    const rejected = await api.pledge('lena', pledgeBody('lena', { iban: IBANS.rejected }));
    assert.strictEqual(rejected.status, 402, rejected.text);
    assert.strictEqual(problemType(rejected), 'payment-declined');
    assert.match(rejected.headers['content-type'], /^application\/problem\+json/);
    payments.down = true;
    const down = await api.pledge('lena', pledgeBody('lena'));
    payments.down = false;
    assert.strictEqual(down.status, 502, down.text);
    assert.strictEqual(problemType(down), 'payment-unavailable');
    const mine = await api.mine('lena');
    assert.strictEqual(mine.status, 200, mine.text);
    assert.deepStrictEqual(mine.json.items, []);
    assert.strictEqual(mine.json.total, 0);
  });
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');
const { normaliseIban } = require('../src/pledges.js');

const IBAN = 'DE89370400440532013000';
const body = (extra = {}) => ({ amount: { value: '10.00', currency: 'EUR' }, day_of_month: 1, iban: 'de89 3704 0044 0532 0130 00', account_holder: 'Lena', ...extra });

test('IBANs are normalised and checked', () => {
  assert.strictEqual(normaliseIban('de89 3704 0044 0532 0130 00'), IBAN);
  assert.strictEqual(normaliseIban('DE89370400440532013001'), null);
  assert.strictEqual(normaliseIban('GB82 WEST 1234 5698 7654 32'), 'GB82WEST12345698765432');
  assert.strictEqual(normaliseIban(42), null);
});

test('a pledge creates a mandate and never shows or logs the IBAN', async () => {
  await withApp(async ({ call, payments, logs }) => {
    const res = await call('POST', '/campaigns/spring/pledges', 'tok-lena', body());
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.json.iban, '•••• 3000');
    assert.deepStrictEqual(payments.calls[0], ['createMandate', { iban: IBAN, account_holder: 'Lena', reference: res.json.id }]);
    const page = await call('GET', '/campaigns/spring');
    assert.deepStrictEqual(page.json.pledged_monthly, { value: '10.00', currency: 'EUR' });
    assert.strictEqual(page.json.supporters_count, 1);
    for (const r of [res, await call('GET', '/me/pledges', 'tok-lena'), await call('GET', '/campaigns/spring/pledges', 'tok-fiona')]) assert.ok(!r.text.includes(IBAN));
    assert.ok(!JSON.stringify(logs).includes(IBAN));
  });
});

test('only the owner or a fundraiser cancels; limits apply', async () => {
  await withApp(async ({ call, payments }) => {
    const res = await call('POST', '/campaigns/spring/pledges', 'tok-lena', body({ anonymous: true }));
    assert.strictEqual((await call('POST', `/pledges/${res.json.id}/cancel`, 'tok-tom')).status, 404);
    assert.strictEqual((await call('GET', '/campaigns/spring/pledges', 'tok-tom')).status, 403);
    assert.deepStrictEqual((await call('GET', '/campaigns/spring/supporters')).json.items.map((s) => s.name), ['Anonymous']);
    assert.strictEqual((await call('POST', `/pledges/${res.json.id}/cancel`, 'tok-lena')).status, 200);
    assert.deepStrictEqual(payments.calls.at(-1), ['cancelMandate', 'md_1']);
    assert.strictEqual((await call('POST', `/pledges/${res.json.id}/cancel`, 'tok-lena')).status, 409);
    assert.strictEqual((await call('POST', '/campaigns/spring/pledges', 'tok-lena', body({ amount: { value: '10000.01', currency: 'EUR' } }))).status, 422);
    assert.strictEqual((await call('POST', '/campaigns/yen/pledges', 'tok-lena', body({ amount: { value: '0', currency: 'JPY' } }))).status, 422);
  });
});

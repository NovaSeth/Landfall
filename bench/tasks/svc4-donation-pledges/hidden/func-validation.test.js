'use strict';
// Functional: validation as docs/conventions.md and docs/payments.md describe it. Invalid values are a 422
// problem document of type validation, every problem at once with a JSON pointer: money in the campaign's currency with
// the right decimals, day_of_month 1 to 28, an IBAN with valid ISO 13616 check digits, a required account holder,
// booleans only true or false. A body that is not a JSON object is 400 bad-request. Nothing reaches the provider.
const test = require('node:test');
const assert = require('node:assert');
const { withService, problemType, pointers, IBANS } = require('./_svc.js');

test('every invalid value is reported with its pointer', async () => {
  await withService(async ({ api, pledgeBody, payments }) => {
    const res = await api.pledge('lena', { amount: { value: '10.5', currency: 'EUR' }, day_of_month: 29, iban: 'DE89370400440532013001', anonymous: 'yes' });
    assert.strictEqual(res.status, 422, res.text);
    assert.match(res.headers['content-type'], /^application\/problem\+json/);
    assert.strictEqual(problemType(res), 'validation');
    assert.strictEqual(res.json.status, 422);
    for (const pointer of ['/amount/value', '/day_of_month', '/iban', '/account_holder', '/anonymous']) {
      assert.ok(pointers(res).includes(pointer), `${pointer} missing from ${JSON.stringify(res.json.errors)}`);
    }
    const cases = [
      [{ amount: { value: '15.00', currency: 'GBP' } }, '/amount/currency'],
      [{ amount: '15.00' }, '/amount'],
      [{ amount: { value: 15, currency: 'EUR' } }, '/amount/value'],
      [{ day_of_month: 0 }, '/day_of_month'],
      [{ day_of_month: '5' }, '/day_of_month'],
      [{ day_of_month: 4.5 }, '/day_of_month'],
      [{ iban: 'DE8937040044053201300' }, '/iban'],
      [{ iban: 'XX00' }, '/iban'],
      [{ iban: 12345 }, '/iban'],
      [{ account_holder: '   ' }, '/account_holder'],
      [{ message: 'x'.repeat(281) }, '/message'],
    ];
    for (const [override, pointer] of cases) {
      const r = await api.pledge('lena', pledgeBody('lena', override));
      assert.strictEqual(r.status, 422, `${JSON.stringify(override)} answered ${r.status}`);
      assert.ok(pointers(r).some((p) => p === pointer || p.startsWith(`${pointer}/`)), `${JSON.stringify(override)}: ${JSON.stringify(r.json?.errors)}`);
    }
    assert.strictEqual(payments.mandates.length, 0, 'an invalid pledge reached the provider');
    for (const iban of [IBANS.jonas, IBANS.mira.toLowerCase(), 'FR14 2004 1010 0505 0001 3M02 606']) {
      const ok = await api.pledge('lena', pledgeBody('lena', { iban }));
      assert.strictEqual(ok.status, 201, `valid IBAN ${iban}: ${ok.text}`);
    }
  });
});

test('a body that is not an object is 400', async () => {
  await withService(async ({ request, tokens }) => {
    for (const body of ['{', '[]', '"x"']) {
      const res = await request('POST', '/campaigns/spring-2026/pledges', { token: tokens.lena, body });
      assert.strictEqual(res.status, 400, body);
      assert.strictEqual(problemType(res), 'bad-request');
    }
  });
});

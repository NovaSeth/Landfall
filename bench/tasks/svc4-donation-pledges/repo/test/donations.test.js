'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');
const { parseAmount, formatAmount } = require('../src/money.js');

test('money is parsed into minor units and formatted back', () => {
  const errors = [];
  assert.strictEqual(parseAmount({ value: '25.50', currency: 'EUR' }, 'EUR', '/amount', errors), 2550);
  assert.strictEqual(parseAmount({ value: '500', currency: 'JPY' }, 'JPY', '/amount', errors), 500);
  assert.deepStrictEqual(errors, []);
  for (const value of ['25.5', '25.500', '-1.00', '1e3', ' 1.00', '01.00', 25]) parseAmount({ value, currency: 'EUR' }, 'EUR', '/amount', errors);
  assert.strictEqual(errors.length, 7);
  assert.deepStrictEqual(formatAmount(5, 'EUR'), { value: '0.05', currency: 'EUR' });
});

test('a donation is charged, recorded and shown on the campaign', async () => {
  await withApp(async ({ call, payments }) => {
    const res = await call('POST', '/campaigns/spring/donations', 'tok-lena', { amount: { value: '12.30', currency: 'EUR' }, payment_token: 'tok_abcdefgh', anonymous: true, message: ' hi ' });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.json.message, 'hi');
    assert.deepStrictEqual(payments.calls[0], ['charge', { amount_minor: 1230, currency: 'EUR', token: 'tok_abcdefgh', reference: res.json.id }]);
    const page = await call('GET', '/campaigns/spring');
    assert.deepStrictEqual(page.json.raised, { value: '12.30', currency: 'EUR' });
    const wall = await call('GET', '/campaigns/spring/supporters');
    assert.deepStrictEqual(wall.json.items.map((s) => s.name), ['Anonymous']);
  });
});

test('limits, declines and roles', async () => {
  await withApp(async ({ call }) => {
    const small = await call('POST', '/campaigns/spring/donations', 'tok-lena', { amount: { value: '0.99', currency: 'EUR' }, payment_token: 'tok_abcdefgh' });
    assert.strictEqual(small.status, 422);
    assert.match(small.headers['content-type'], /problem\+json/);
    assert.deepStrictEqual(small.json.errors.map((e) => e.pointer), ['/amount/value']);
    const declined = await call('POST', '/campaigns/spring/donations', 'tok-lena', { amount: { value: '5.00', currency: 'EUR' }, payment_token: 'tok_declined00' });
    assert.strictEqual(declined.status, 402);
    assert.strictEqual((await call('GET', '/campaigns/spring/donations', 'tok-lena')).status, 403);
    assert.strictEqual((await call('GET', '/campaigns/spring/donations', 'tok-fiona')).json.total, 0);
  });
});

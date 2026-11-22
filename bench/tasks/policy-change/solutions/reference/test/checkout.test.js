'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { orderSummary } = require('../src/checkout.js');

test('a small cart pays for shipping and gets no discount', () => {
  assert.deepStrictEqual(orderSummary([{ unitPrice: 4999, quantity: 2 }]), {
    net: 9998,
    discount: 0,
    shipping: 1999,
    total: 11997,
  });
});

test('a large cart gets the volume discount and free shipping', () => {
  assert.deepStrictEqual(orderSummary([{ unitPrice: 60000, quantity: 2 }, { unitPrice: 1500, quantity: 4 }]), {
    net: 126000,
    discount: 3150,
    shipping: 0,
    total: 122850,
  });
});

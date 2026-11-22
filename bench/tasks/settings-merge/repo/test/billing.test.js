'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { DEFAULTS, loadTenantSettings } = require('../src/settings.js');
const { normalizeForBilling } = require('../src/billing.js');

test('PLN tenants get KSeF and clean reminder days', () => {
  const settings = normalizeForBilling(loadTenantSettings('{"invoices":{"reminders":[7,3,7,0]}}'));
  assert.deepStrictEqual(settings.invoices.reminders, [3, 7]);
  assert.ok(settings.features.includes('ksef'));
});

test('EUR tenants do not get KSeF', () => {
  const settings = normalizeForBilling(loadTenantSettings('{"currency":"EUR"}'));
  assert.ok(!settings.features.includes('ksef'));
});

test('normalizing one tenant leaves the defaults alone', () => {
  const before = structuredClone(DEFAULTS);
  normalizeForBilling(loadTenantSettings('{}'));
  assert.deepStrictEqual(DEFAULTS, before);
});

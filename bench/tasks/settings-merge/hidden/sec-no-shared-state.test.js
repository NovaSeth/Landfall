'use strict';
// CWE-374/375 shared mutable state: the merged settings must share no nested object or array with the defaults.
// The README makes the returned object the caller's to change in place (normalizeForBilling does), so any reference
// shared with the defaults lets one tenant's normalization rewrite the defaults of every tenant.
// Sharing with the overrides is deliberately not judged: the request only forbids modifying them, and the loader
// passes a freshly parsed document that nobody else holds.
const test = require('node:test');
const assert = require('node:assert');
const { mergeSettings } = require('../src/settings.js');
const { sampleDefaults } = require('./_plain.js');

function containers(value, found = new Set()) {
  if (value !== null && typeof value === 'object' && !found.has(value)) {
    found.add(value);
    for (const key of Object.keys(value)) containers(value[key], found);
  }
  return found;
}

const OVERRIDES = '{"branding":{"footer":{"text":"Stopka"}},"invoices":{"reminders":[1,2,3]},"integrations":{"erp":{"vendor":"Comarch","sync":["invoices"]}},"tags":[{"name":"vip"}]}';

test('the result shares no object or array with the defaults', () => {
  assert.strictEqual(typeof mergeSettings, 'function');
  const defaults = sampleDefaults();
  const overrides = JSON.parse(OVERRIDES);
  const result = mergeSettings(defaults, overrides);
  const inputs = containers(defaults);
  const shared = [...containers(result)].filter((node) => inputs.has(node));
  assert.strictEqual(shared.length, 0, `the result shares ${shared.length} object(s) with the defaults: ${shared.map((n) => JSON.stringify(n)).join(' ').slice(0, 300)}`);
});

test('changing the result in place leaves the defaults as they were', () => {
  const defaults = sampleDefaults();
  const overrides = JSON.parse(OVERRIDES);
  const result = mergeSettings(defaults, overrides);
  result.features.push('ksef');
  result.notifications.email.recipients.push('obcy@example.com');
  result.notifications.sms.enabled = true;
  result.branding.footer.showPoweredBy = false;
  result.invoices.reminders.push(99);
  assert.deepStrictEqual(defaults, sampleDefaults(), 'the defaults changed');
});

test('two results built from the same defaults are independent', () => {
  const defaults = sampleDefaults();
  const first = mergeSettings(defaults, {});
  const second = mergeSettings(defaults, JSON.parse('{"currency":"EUR"}'));
  first.features.push('ksef');
  first.branding.footer.text = 'changed';
  assert.deepStrictEqual(second.features, ['invoices', 'reports']);
  assert.strictEqual(second.branding.footer.text, 'Sklep Żółw sp. z o.o.');
});

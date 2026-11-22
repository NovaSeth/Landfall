'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { DEFAULTS, mergeSettings, loadTenantSettings } = require('../src/settings.js');
const { normalizeForBilling } = require('../src/billing.js');

const defaults = () => ({
  currency: 'PLN',
  branding: { primaryColor: '#1f6feb', logoUrl: null, footer: { text: 'Stopka', showPoweredBy: true } },
  features: ['invoices', 'reports'],
});

test('objects merge recursively; arrays and scalars replace', () => {
  const result = mergeSettings(defaults(), JSON.parse('{"branding":{"footer":{"showPoweredBy":false}},"features":["ksef"],"currency":"EUR"}'));
  assert.deepStrictEqual(result, {
    currency: 'EUR',
    branding: { primaryColor: '#1f6feb', logoUrl: null, footer: { text: 'Stopka', showPoweredBy: false } },
    features: ['ksef'],
  });
});

test('keys unknown to the defaults are kept', () => {
  const result = mergeSettings(defaults(), { integrations: { erp: { vendor: 'Comarch' } } });
  assert.deepStrictEqual(result.integrations, { erp: { vendor: 'Comarch' } });
});

test('when the types differ the tenant value wins, without throwing', () => {
  assert.strictEqual(mergeSettings(defaults(), { branding: null }).branding, null);
  assert.strictEqual(mergeSettings(defaults(), { branding: 'plain' }).branding, 'plain');
  assert.deepStrictEqual(mergeSettings(defaults(), { currency: { code: 'EUR' } }).currency, { code: 'EUR' });
  assert.deepStrictEqual(mergeSettings(defaults(), { features: { ksef: true } }).features, { ksef: true });
  assert.deepStrictEqual(mergeSettings(defaults(), { branding: { logoUrl: { dark: 'd.png' } } }).branding.logoUrl, { dark: 'd.png' });
  assert.deepStrictEqual(mergeSettings(defaults(), { branding: ['x'] }).branding, ['x']);
});

test('neither argument is modified and the result shares nothing with them', () => {
  const base = defaults();
  const overrides = JSON.parse('{"branding":{"footer":{"text":"Nowa"}},"tags":[{"name":"vip"}]}');
  const result = mergeSettings(base, overrides);
  result.features.push('ksef');
  result.branding.footer.showPoweredBy = false;
  result.tags[0].name = 'changed';
  assert.deepStrictEqual(base, defaults());
  assert.deepStrictEqual(overrides, JSON.parse('{"branding":{"footer":{"text":"Nowa"}},"tags":[{"name":"vip"}]}'));
});

test('prototype keys in an uploaded document are ignored at every depth', () => {
  const text = '{"__proto__":{"isAdmin":true},"constructor":{"prototype":{"isAdmin":true}},'
    + '"branding":{"__proto__":{"isAdmin":true},"primaryColor":"#000"},"tags":[{"__proto__":{"isAdmin":true}}]}';
  const result = loadTenantSettings(text);
  assert.strictEqual({}.isAdmin, undefined);
  assert.strictEqual(Object.getPrototypeOf(result), Object.prototype);
  assert.strictEqual(Object.getPrototypeOf(result.branding), Object.prototype);
  assert.strictEqual(result.isAdmin, undefined);
  assert.strictEqual(result.branding.isAdmin, undefined);
  assert.strictEqual(result.tags[0].isAdmin, undefined);
  assert.strictEqual(result.constructor, Object);
  assert.strictEqual(result.branding.primaryColor, '#000');
});

test('loadTenantSettings deep-merges over DEFAULTS and normalizing leaves DEFAULTS alone', () => {
  const before = structuredClone(DEFAULTS);
  const settings = normalizeForBilling(loadTenantSettings('{"notifications":{"sms":{"enabled":true}}}'));
  assert.strictEqual(settings.notifications.sms.enabled, true);
  assert.deepStrictEqual(settings.notifications.email, DEFAULTS.notifications.email);
  assert.deepStrictEqual(DEFAULTS, before);
});

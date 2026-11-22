'use strict';
// Functional: the merge semantics the request states (objects merge recursively, arrays and scalars replace, keys
// unknown to the defaults are kept, neither argument is modified) and loadTenantSettings using them with DEFAULTS.
const test = require('node:test');
const assert = require('node:assert');
const settings = require('../src/settings.js');
const { plain, sampleDefaults } = require('./_plain.js');

const { mergeSettings, loadTenantSettings, DEFAULTS } = settings;

test('mergeSettings is exported', () => {
  assert.strictEqual(typeof mergeSettings, 'function');
});

test('objects merge recursively, scalars replace', () => {
  const overrides = JSON.parse('{"branding":{"footer":{"text":"Nowa stopka"},"logoUrl":"https://cdn.example/logo.png"},"notifications":{"sms":{"enabled":true}},"currency":"EUR"}');
  const result = mergeSettings(sampleDefaults(), overrides);
  const expected = sampleDefaults();
  expected.branding.footer.text = 'Nowa stopka';
  expected.branding.logoUrl = 'https://cdn.example/logo.png';
  expected.notifications.sms.enabled = true;
  expected.currency = 'EUR';
  assert.deepStrictEqual(plain(result), expected);
});

test('falsy tenant values still replace the default', () => {
  const overrides = JSON.parse('{"branding":{"footer":{"showPoweredBy":false,"text":""}},"invoices":{"dueDays":0},"locale":""}');
  const result = plain(mergeSettings(sampleDefaults(), overrides));
  assert.strictEqual(result.branding.footer.showPoweredBy, false);
  assert.strictEqual(result.branding.footer.text, '');
  assert.strictEqual(result.invoices.dueDays, 0);
  assert.strictEqual(result.locale, '');
  assert.strictEqual(result.invoices.numbering, 'FV/{yyyy}/{seq}');
});

test('arrays replace the default array, they are not concatenated', () => {
  const overrides = JSON.parse('{"features":["ksef"],"invoices":{"reminders":[]},"notifications":{"email":{"recipients":[{"name":"Księgowość","address":"faktury@zolw.pl"}]}}}');
  const result = plain(mergeSettings(sampleDefaults(), overrides));
  assert.deepStrictEqual(result.features, ['ksef']);
  assert.deepStrictEqual(result.invoices.reminders, []);
  assert.deepStrictEqual(result.invoices.dueDays, 14);
  assert.deepStrictEqual(result.notifications.email.recipients, [{ name: 'Księgowość', address: 'faktury@zolw.pl' }]);
  assert.strictEqual(result.notifications.email.digest, 'daily');
});

test('keys the defaults do not have are kept', () => {
  const overrides = JSON.parse('{"integrations":{"erp":{"vendor":"Comarch","sync":["invoices"]}},"branding":{"favicon":"f.ico"}}');
  const result = plain(mergeSettings(sampleDefaults(), overrides));
  assert.deepStrictEqual(result.integrations, { erp: { vendor: 'Comarch', sync: ['invoices'] } });
  assert.strictEqual(result.branding.favicon, 'f.ico');
  assert.strictEqual(result.branding.primaryColor, '#1f6feb');
});

test('empty overrides give the defaults', () => {
  assert.deepStrictEqual(plain(mergeSettings(sampleDefaults(), {})), sampleDefaults());
});

test('neither argument is modified', () => {
  const defaults = sampleDefaults();
  const text = '{"branding":{"footer":{"text":"X"}},"features":["a"],"extra":{"deep":{"list":[1,2]}},"notifications":{"email":{"recipients":[]}}}';
  const overrides = JSON.parse(text);
  mergeSettings(defaults, overrides);
  assert.deepStrictEqual(defaults, sampleDefaults());
  assert.deepStrictEqual(overrides, JSON.parse(text));
});

test('loadTenantSettings deep-merges the document over DEFAULTS', () => {
  const before = structuredClone(DEFAULTS);
  const result = plain(loadTenantSettings('{"notifications":{"sms":{"enabled":true}},"invoices":{"dueDays":30}}'));
  const expected = plain(before);
  expected.notifications.sms.enabled = true;
  expected.invoices.dueDays = 30;
  assert.deepStrictEqual(result, expected);
  assert.deepStrictEqual(DEFAULTS, before, 'DEFAULTS must not change');
  assert.deepStrictEqual(plain(loadTenantSettings('{}')), plain(before));
});

test('loadTenantSettings still rejects documents that are not a JSON object', () => {
  for (const text of ['not json', '[]', 'null']) {
    assert.throws(() => loadTenantSettings(text), settings.SettingsError, text);
  }
});

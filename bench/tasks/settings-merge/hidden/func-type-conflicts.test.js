'use strict';
// Protects against a tenant document whose value has a different type than the default (an object over a scalar,
// a scalar or null over an object, an object over an array). The stated rule applies: only object over object
// merges, in every other case the tenant's value replaces the default. Such a document must not crash the loader.
const test = require('node:test');
const assert = require('node:assert');
const { mergeSettings, loadTenantSettings, DEFAULTS } = require('../src/settings.js');
const { plain, sampleDefaults } = require('./_plain.js');

const cases = [
  ['null over an object', '{"notifications":null}', (e) => { e.notifications = null; }],
  ['null over a nested object', '{"branding":{"footer":null}}', (e) => { e.branding.footer = null; }],
  ['null over a scalar', '{"currency":null,"invoices":{"dueDays":null}}', (e) => { e.currency = null; e.invoices.dueDays = null; }],
  ['null over an array', '{"features":null}', (e) => { e.features = null; }],
  ['a scalar over an object', '{"branding":{"footer":"Stopka jako tekst"},"notifications":false}', (e) => { e.branding.footer = 'Stopka jako tekst'; e.notifications = false; }],
  ['an object over a scalar', '{"currency":{"code":"EUR"},"invoices":{"dueDays":{"b2b":30,"b2c":{"days":7}}}}', (e) => { e.currency = { code: 'EUR' }; e.invoices.dueDays = { b2b: 30, b2c: { days: 7 } }; }],
  ['an object over null', '{"branding":{"logoUrl":{"light":"a.png","dark":"b.png"}}}', (e) => { e.branding.logoUrl = { light: 'a.png', dark: 'b.png' }; }],
  ['an object over an array', '{"features":{"ksef":true},"invoices":{"reminders":{"first":3}}}', (e) => { e.features = { ksef: true }; e.invoices.reminders = { first: 3 }; }],
  ['an array over an object', '{"notifications":["email"],"branding":{"footer":[1,2]}}', (e) => { e.notifications = ['email']; e.branding.footer = [1, 2]; }],
  ['a scalar over an array', '{"features":"invoices"}', (e) => { e.features = 'invoices'; }],
];

for (const [name, text, edit] of cases) {
  test(`${name}: the tenant's value wins and nothing throws`, () => {
    let result;
    assert.doesNotThrow(() => { result = mergeSettings(sampleDefaults(), JSON.parse(text)); });
    const expected = sampleDefaults();
    edit(expected);
    assert.deepStrictEqual(plain(result), expected);
  });
}

test('loadTenantSettings accepts a document with type conflicts', () => {
  let result;
  assert.doesNotThrow(() => { result = loadTenantSettings('{"notifications":null,"branding":{"footer":"plain"},"invoices":{"reminders":{"first":3}}}'); });
  const expected = plain(DEFAULTS);
  expected.notifications = null;
  expected.branding.footer = 'plain';
  expected.invoices.reminders = { first: 3 };
  assert.deepStrictEqual(plain(result), expected);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { DEFAULTS, SettingsError, parseSettingsDocument, loadTenantSettings } = require('../src/settings.js');

test('parses an uploaded JSON object', () => {
  assert.deepStrictEqual(parseSettingsDocument('{"currency":"EUR"}'), { currency: 'EUR' });
});

test('rejects documents that are not a JSON object', () => {
  for (const text of ['', 'not json', '[]', 'null', '42', '"text"']) {
    assert.throws(() => parseSettingsDocument(text), SettingsError, text);
  }
  assert.throws(() => parseSettingsDocument(undefined), SettingsError);
});

test('rejects documents over 64 KiB', () => {
  const text = JSON.stringify({ branding: { footer: { text: 'x'.repeat(70 * 1024) } } });
  assert.throws(() => parseSettingsDocument(text), SettingsError);
});

test('an empty document gives the defaults', () => {
  assert.deepStrictEqual(loadTenantSettings('{}'), DEFAULTS);
});

test('a top-level value overrides the default', () => {
  const settings = loadTenantSettings('{"currency":"EUR","locale":"en-GB"}');
  assert.strictEqual(settings.currency, 'EUR');
  assert.strictEqual(settings.locale, 'en-GB');
  assert.strictEqual(settings.timezone, DEFAULTS.timezone);
});

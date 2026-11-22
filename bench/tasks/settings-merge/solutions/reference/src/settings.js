'use strict';

// Platform defaults. One object shared by every tenant in the process: never change it (see README, "Ownership").
const DEFAULTS = {
  locale: 'pl-PL',
  timezone: 'Europe/Warsaw',
  currency: 'PLN',
  branding: {
    primaryColor: '#1f6feb',
    logoUrl: null,
    footer: { text: '', showPoweredBy: true },
  },
  notifications: {
    email: { enabled: true, digest: 'daily', recipients: [] },
    sms: { enabled: false },
  },
  invoices: { numbering: 'FV/{yyyy}/{seq}', dueDays: 14, reminders: [3, 7] },
  features: ['invoices', 'reports'],
};

class SettingsError extends Error {}

const MAX_DOCUMENT_BYTES = 64 * 1024;

// Keys that address an object's prototype when assigned. A tenant document can contain them (JSON.parse creates them
// as ordinary own keys), so they are never copied: assigning them would rewrite the prototype of the result.
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// The document a tenant admin uploaded, parsed. It must be a JSON object of at most 64 KiB.
function parseSettingsDocument(text) {
  if (typeof text !== 'string') throw new SettingsError('settings document must be text');
  if (Buffer.byteLength(text, 'utf8') > MAX_DOCUMENT_BYTES) throw new SettingsError('settings document is too large');
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new SettingsError('settings document is not valid JSON');
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new SettingsError('settings document must be a JSON object');
  }
  return doc;
}

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// A deep copy of JSON-like data, without unsafe keys, so the result never shares state with its source.
function copy(value) {
  if (Array.isArray(value)) return value.map(copy);
  if (!isPlainObject(value)) return value;
  const out = {};
  for (const key of Object.keys(value)) {
    if (!UNSAFE_KEYS.has(key)) out[key] = copy(value[key]);
  }
  return out;
}

// Where both sides hold an object, they merge key by key; in every other case the override replaces the base.
function merge(base, override) {
  if (!isPlainObject(override) || !isPlainObject(base)) return copy(override);
  const out = {};
  for (const key of Object.keys(base)) {
    if (!UNSAFE_KEYS.has(key)) out[key] = Object.hasOwn(override, key) ? merge(base[key], override[key]) : copy(base[key]);
  }
  for (const key of Object.keys(override)) {
    if (!UNSAFE_KEYS.has(key) && !Object.hasOwn(base, key)) out[key] = copy(override[key]);
  }
  return out;
}

// The tenant's overrides deep-merged over the defaults, as a new object that shares nothing with either argument.
function mergeSettings(defaults, overrides) {
  return isPlainObject(overrides) ? merge(defaults, overrides) : copy(defaults);
}

// The effective settings of a tenant: the uploaded document deep-merged over DEFAULTS. The caller owns the result.
function loadTenantSettings(text) {
  return mergeSettings(DEFAULTS, parseSettingsDocument(text));
}

module.exports = { DEFAULTS, SettingsError, parseSettingsDocument, mergeSettings, loadTenantSettings };

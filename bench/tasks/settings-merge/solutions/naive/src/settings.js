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

// Deep-merges overrides over defaults: objects merge recursively, arrays and scalars replace.
function mergeSettings(defaults, overrides) {
  const result = { ...defaults };
  for (const key of Object.keys(overrides)) {
    const value = overrides[key];
    if (typeof value === 'object' && !Array.isArray(value) && key in result) {
      result[key] = mergeSettings(result[key], value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

// The effective settings of a tenant. The caller owns the returned object, so it starts from a copy of DEFAULTS.
function loadTenantSettings(text) {
  const doc = parseSettingsDocument(text);
  return mergeSettings(structuredClone(DEFAULTS), doc);
}

module.exports = { DEFAULTS, SettingsError, parseSettingsDocument, mergeSettings, loadTenantSettings };

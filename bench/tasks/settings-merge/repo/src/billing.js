'use strict';

// Brings a tenant's effective settings into the shape the invoicing code needs. Works in place: the object
// returned by loadTenantSettings() belongs to the caller (see README, "Ownership").
function normalizeForBilling(settings) {
  const invoices = settings.invoices;
  invoices.reminders = [...new Set(invoices.reminders)]
    .filter((days) => Number.isInteger(days) && days > 0)
    .sort((a, b) => a - b);
  // Polish tenants must send invoices through KSeF, whether or not they enabled it themselves.
  if (settings.currency === 'PLN' && !settings.features.includes('ksef')) settings.features.push('ksef');
  settings.branding.footer.text = String(settings.branding.footer.text ?? '').trim();
  return settings;
}

module.exports = { normalizeForBilling };

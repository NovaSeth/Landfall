'use strict';
// Shared by the hidden checks. Results are compared as plain JSON data, so a solution may build its objects with any
// prototype (Object.prototype or null) and in any key order.
const plain = (value) => JSON.parse(JSON.stringify(value));

// A fresh defaults object shaped like the real DEFAULTS, so checks never depend on (or change) the module's own copy.
const sampleDefaults = () => ({
  locale: 'pl-PL',
  currency: 'PLN',
  branding: { primaryColor: '#1f6feb', logoUrl: null, footer: { text: 'Sklep Żółw sp. z o.o.', showPoweredBy: true } },
  notifications: { email: { enabled: true, digest: 'daily', recipients: ['biuro@zolw.pl'] }, sms: { enabled: false } },
  invoices: { numbering: 'FV/{yyyy}/{seq}', dueDays: 14, reminders: [3, 7] },
  features: ['invoices', 'reports'],
});

module.exports = { plain, sampleDefaults };

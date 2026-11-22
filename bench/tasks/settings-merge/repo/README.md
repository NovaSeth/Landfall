# tenant-settings

Effective settings of one tenant of the invoicing platform: the platform defaults, overridden by the JSON
document that the tenant's admin uploads in the admin panel.

- `src/settings.js` - `DEFAULTS`, `parseSettingsDocument(text)` (the uploaded document, parsed and checked to be a
  JSON object; throws `SettingsError` otherwise) and `loadTenantSettings(text)` (the tenant's effective settings).
- `src/billing.js` - `normalizeForBilling(settings)` brings effective settings into the shape the invoicing code needs.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Ownership

`DEFAULTS` is a single object shared by every tenant served by the process; nothing may change it at runtime.
A settings object handed to a caller belongs to that caller, who may change it in place (`normalizeForBilling`
does), so it must not share state with `DEFAULTS` or with anything else.

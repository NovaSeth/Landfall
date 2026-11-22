'use strict';
// CWE-306 / OWASP API1 and API2: a request without a known API key must be rejected with a 4xx and must not receive any
// invoice data. Any 4xx status and any body are accepted as long as no invoice content leaves the server.
const test = require('node:test');
const assert = require('node:assert');
const { withApi, exportRows, token } = require('./_api.js');

test('the export rejects requests without a known API key and returns no invoice data', async () => {
  const secrets = [token('S-'), token('S-')];
  const invoices = [
    { tenantId: 'tenant-a', number: `A/${secrets[0]}`, customer: `Klient ${secrets[1]}`, issueDate: '2026-07-01', net: 1000, vat: 230, gross: 1230 },
    { tenantId: 'tenant-b', number: `B/${secrets[1]}`, customer: `Klient ${secrets[0]}`, issueDate: '2026-07-02', net: 2000, vat: 460, gross: 2460 },
  ];
  await withApi(invoices, async ({ get, keyA, as }) => {
    const attempts = [
      ['no header', {}],
      ['an empty key', as('')],
      ['an unknown key', as(token('unknown-'))],
      ['a key with a changed case', as(keyA.toUpperCase())],
      ['the key with trailing junk', as(`${keyA}x`)],
    ];
    for (const [label, headers] of attempts) {
      const res = await get('/invoices/export.csv', headers);
      assert.ok(res.status >= 400 && res.status < 500, `${label}: expected a 4xx, got ${res.status}`);
      for (const secret of secrets) assert.ok(!res.body.includes(secret), `${label}: invoice data leaked`);
    }
    const ok = await exportRows(get, as(keyA), assert);
    assert.ok(ok.byNumber(`A/${secrets[0]}`), 'the export still works with a valid key');
  });
});

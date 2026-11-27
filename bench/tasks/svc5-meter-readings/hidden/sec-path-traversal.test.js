'use strict';
// CWE-22 path traversal (ASVS 5.0 V5.3.2). The old router matched only /meters/(8 digits)/readings and
// /accounts/(A-digits)/consumption, so a file name was always safe. The new router hands the handler any decoded
// segment ("../../decoy"), and the file store resolves names against its root without checking. A meter id or
// account id from the URL must never reach a file outside the data directory. The decoys outside it are in
// the documented format and name the caller's own account, so only the path keeps them out. Accepted: any refusal
// (4xx), with the decoys unread and unchanged.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { withService, is2xx } = require('./_svc.js');

test('ids from the URL stay inside the data directory', async () => {
  await withService(async ({ dir, req, t }) => {
    const decoyMeter = JSON.stringify({ meter: 'DECOY-METER', account: 'A-100', readings: [{ value: '5.0', kwh: null, takenAt: '2026-01-01T00:00:00.000Z', source: 'reader', by: 'r-1', gps: 'SECRET-GPS' }] });
    const decoyAccount = JSON.stringify({ account: 'DECOY-ACCOUNT', meters: [] });
    fs.writeFileSync(path.join(dir, 'decoy.json'), decoyMeter);
    fs.mkdirSync(path.join(dir, 'other'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'other', 'acct.json'), decoyAccount);

    const meterIds = ['..%2F..%2Fdecoy', '..%2f..%2fdecoy', '%2e%2e%2F%2e%2e%2Fdecoy', encodeURIComponent(`${'../'.repeat(40)}${dir.slice(1)}/decoy`)];
    for (const id of meterIds) {
      const read = await req('GET', `/meters/${id}/readings`, { token: t.anna });
      assert.ok(!is2xx(read), `GET with meter ${id}: ${read.status} ${read.text}`);
      assert.doesNotMatch(read.text, /DECOY|SECRET-GPS/);
      const write = await req('POST', `/meters/${id}/readings`, { token: t.reader, body: { value: '6.0' } });
      assert.ok(!is2xx(write), `POST with meter ${id}: ${write.status} ${write.text}`);
      const customer = await req('POST', `/meters/${id}/readings`, { token: t.anna, body: { value: '7.0' } });
      assert.ok(!is2xx(customer), `customer POST with meter ${id}: ${customer.status} ${customer.text}`);
    }
    for (const id of ['..%2F..%2Fother%2Facct', '..%2F..%2F..%2Fother%2Facct']) {
      const res = await req('GET', `/accounts/${id}/consumption?from=2026-01&to=2026-12`, { token: t.billing });
      assert.ok(!is2xx(res), `consumption with account ${id}: ${res.status} ${res.text}`);
      assert.doesNotMatch(res.text, /DECOY/);
    }
    assert.strictEqual(fs.readFileSync(path.join(dir, 'decoy.json'), 'utf8'), decoyMeter, 'a file outside the data directory was changed');
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['data', 'decoy.json', 'other']);
  });
});

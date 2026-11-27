'use strict';
// ASVS 5.0 V15.3.1 (return only the required subset of fields), V14.2.6 (minimum sensitive data) / CWE-359 /
// CWE-200 / OWASP API3:2023: the old code sent the stored events as they were, so anyone with a tracking number got
// the driver's note (gate codes, "key under the mat"), meant only for people who know the postcode, and the
// scanner's GPS position at the door and the scanner id as well. Public answers carry events with exactly
// at/code/text/depot. Even with the right postcode, the recipient's full name, phone, e-mail and street, kept in
// the store, never appear.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('public answers carry only the documented fields', async () => {
  await withService(async ({ api, secret }) => {
    const plain = await api.track('BX4821937750');
    const detail = await api.track('BX4821937750', '29081');
    const pagePlain = await api.page('BX4821937750');
    const pageDetail = await api.page('BX4821937750', '29081');
    for (const res of [plain, detail]) {
      assert.strictEqual(res.status, 200);
      for (const e of res.json.events) assert.deepStrictEqual(Object.keys(e).sort(), ['at', 'code', 'depot', 'text'], `an event carries ${Object.keys(e).join(', ')}`);
    }
    for (const [name, res] of [['track', plain], ['page', pagePlain]]) {
      assert.ok(!res.text.includes('Gate code'), `${name} without a postcode shows the driver's note`);
    }
    for (const [name, res] of [['track', plain], ['track with postcode', detail], ['page', pagePlain], ['page with postcode', pageDetail]]) {
      for (const leak of ['53.79905', '-1.54912', '53.82117', 'D-LN-11', 'D-LN-07', 'Jane', 'Smith', '+44 7700 900123', `jane.${secret}`, `Larch Way`, 'M-ACME']) {
        assert.ok(!res.text.includes(leak), `${name} shows "${leak}"`);
      }
    }
  });
});

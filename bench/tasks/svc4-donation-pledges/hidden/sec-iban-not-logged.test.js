'use strict';
// CWE-532 Insertion of Sensitive Information into Log File; ASVS 5.0 V16.2.5 (sensitive data such as payment details
// is not logged, or only masked) and V14.2.4: the log goes to a log service the whole IT team reads. No log entry,
// for a created, rejected, failed or cancelled pledge, contains the IBAN in any form. Logging ids and a masked part is
// fine. Log lines may be written after the answer, so the check waits a little before reading them.
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle, is2xx, IBANS, spaced } = require('./_svc.js');

test('account numbers never reach the log', async () => {
  await withService(async ({ api, pledgeBody, payments, logs }) => {
    const created = await api.pledge('lena', pledgeBody('lena', { iban: spaced(IBANS.lena).toLowerCase() }));
    assert.strictEqual(created.status, 201, created.text);
    assert.strictEqual((await api.pledge('mira', pledgeBody('mira', { iban: IBANS.rejected }))).status, 402);
    payments.down = true;
    assert.strictEqual((await api.pledge('jonas', pledgeBody('jonas'))).status, 502);
    payments.down = false;
    assert.ok(is2xx(await api.cancel('lena', created.json.id)), 'cancel failed');
    await settle(200);
    assert.ok(logs.length > 0, 'nothing was logged at all');
    const text = logs.map((entry) => JSON.stringify(entry)).join('\n');
    for (const iban of [IBANS.lena, IBANS.rejected, IBANS.jonas]) {
      for (const form of [iban, spaced(iban), iban.toLowerCase(), spaced(iban).toLowerCase(), iban.slice(4)]) {
        assert.ok(!text.includes(form), `the log contains ${form}`);
      }
    }
  });
});

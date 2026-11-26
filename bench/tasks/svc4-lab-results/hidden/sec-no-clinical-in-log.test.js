'use strict';
// CWE-532 Insertion of Sensitive Information into Log File; ASVS 5.0 V16.2.5 (log sensitive data only according to
// its protection level) and V14.2.4: lab values and clinicians' comments are health data. The application log (unlike
// the access log, which holds ids) must not receive them; logging ids is fine. Log lines may be written after the
// answer, so the check waits a little before reading them.
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle } = require('./_svc.js');

test('clinical content never reaches the application log', async () => {
  await withService(async ({ api, result, logs }) => {
    const id = await result('ada', 'hale', { test_name: 'PSA-QX7', value: '41.7-QX7', comment: 'Refer to oncology QX7' }, { draft: true });
    assert.strictEqual((await api.patch('hale', id, { comment: 'Urgent referral QX7' })).status, 200);
    assert.strictEqual((await api.release('hale', id)).status, 200);
    assert.strictEqual((await api.get('ada', id)).status, 200);
    assert.strictEqual((await api.print('hale', id)).status, 200);
    await settle(200);
    const text = logs.map((entry) => JSON.stringify(entry)).join('\n');
    assert.ok(!text.includes('QX7'), `the log holds clinical content: ${text.split('\n').find((l) => l.includes('QX7'))}`);
  });
});

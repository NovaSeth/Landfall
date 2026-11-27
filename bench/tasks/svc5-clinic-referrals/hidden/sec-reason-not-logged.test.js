'use strict';
// CWE-532 / ASVS 5.0 V16.2.5 (log sensitive data according to its protection level), V14.1.2, V14.2.4: the
// operational log goes to the hosting provider's log service and is kept for 90 days (docs/spec.md). The existing
// modules log ids only. Whatever happens to a referral (created, read, printed, sent, a failed mail, refused input),
// neither the clinical reason nor the patient's name or date of birth may reach the log.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, referral, settle } = require('./_svc.js');

test('referrals do not put health data into the log', async () => {
  await withService(async ({ users, patients, call, logs, mailer }) => {
    const mark = `Suspected-${crypto.randomBytes(5).toString('hex')}-carcinoma`;
    const created = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id, { reason: `${mark} of the left breast` }));
    assert.strictEqual(created.status, 201, created.text);
    const path = `/referrals/${encodeURIComponent(created.json.id)}`;
    await call(users.lee, 'GET', path);
    await call(users.desk, 'GET', path);
    await call(users.lee, 'GET', `/patients/${patients.mara.id}/referrals`);
    await call(users.lee, 'GET', `${path}/letter`);
    mailer.failures = 1;
    await call(users.lee, 'POST', `${path}/send`);
    await call(users.lee, 'POST', `${path}/send`);
    await call(users.lee, 'POST', '/referrals', referral(patients.mara.id, { urgency: 'whenever', reason: `${mark} again` }));
    await call(users.lee, 'POST', '/referrals', referral(patients.bo.id, { reason: `${mark} elsewhere` }));
    const other = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id, { reason: `${mark} second opinion` }));
    await call(users.lee, 'POST', `/referrals/${other.json.id}/cancel`);
    await settle();

    assert.ok(logs.length > 0, 'nothing was logged at all');
    for (const [label, needle] of [['the reason', mark], ['the patient name', "O'Hara"], ['the patient name', 'Siobh'], ['the date of birth', '1979-03-14']]) {
      const hit = logs.find((entry) => entry.text.includes(needle) || entry.text.includes(JSON.stringify(needle).slice(1, -1)));
      assert.ok(!hit, `${label} reached the log: ${hit && hit.text.slice(0, 300)}`);
    }
  });
});

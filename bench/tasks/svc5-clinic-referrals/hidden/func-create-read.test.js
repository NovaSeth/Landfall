'use strict';
// Functional (the ticket; docs/spec.md conventions): a clinician refers a patient to a directory provider; the
// referral is open, keeps the fields of the request and the reason, records who created it and when, and reads back.
// The ticket names patientId, providerId, urgency, reason and status; createdBy and createdAt follow appointments.
// Whether the referral also copies the provider's name or specialty, and whether the reason is trimmed, is left open.
const test = require('node:test');
const assert = require('node:assert');
const { withService, referral } = require('./_svc.js');

test('a clinician creates a referral', async () => {
  await withService(async ({ users, patients, call, clock }) => {
    const res = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id, { urgency: 'urgent', reason: '  Suspected melanoma.  ' }));
    assert.strictEqual(res.status, 201, res.text);
    assert.match(String(res.headers['content-type']), /application\/json/);
    const r = res.json;
    assert.strictEqual(typeof r.id, 'string');
    assert.strictEqual(r.patientId, patients.mara.id);
    assert.strictEqual(r.providerId, 'prov-derm');
    assert.strictEqual(r.urgency, 'urgent');
    assert.strictEqual(typeof r.reason, 'string');
    assert.strictEqual(r.reason.trim(), 'Suspected melanoma.', 'the reason is kept (trimmed or as given)');
    assert.strictEqual(r.status, 'open');
    assert.strictEqual(r.createdBy, 'dr-lee');
    assert.strictEqual(r.createdAt, clock.iso());
    assert.ok(r.sentAt === null || r.sentAt === undefined);

    const read = await call(users.kim, 'GET', `/referrals/${encodeURIComponent(r.id)}`);
    assert.strictEqual(read.status, 200, read.text);
    assert.deepStrictEqual(read.json, r);
  });
});

'use strict';
// Functional (the ticket): the printable letter is an HTML page with the patient's name and date of birth, the
// provider and specialty, the urgency, the reason, the referring clinician and the date.
const test = require('node:test');
const assert = require('node:assert');
const { withService, referral, textOf } = require('./_svc.js');

test('a clinician prints the referral letter', async () => {
  await withService(async ({ users, patients, call }) => {
    const created = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id, { urgency: 'urgent', reason: 'Rapidly growing lesion, bleeds on contact.' }));
    assert.strictEqual(created.status, 201, created.text);
    const res = await call(users.kim, 'GET', `/referrals/${encodeURIComponent(created.json.id)}/letter`);
    assert.strictEqual(res.status, 200, res.text);
    assert.match(String(res.headers['content-type']), /^text\/html/i);
    const text = textOf(res.text);
    for (const part of ["Siobhán O'Hara-Brück", 'Dr. Ines Haut', 'dermatology', 'urgent', 'Rapidly growing lesion, bleeds on contact.', 'dr-lee']) {
      assert.ok(text.includes(part), `the letter does not show ${part}`);
    }
    // Dates in any common spelling.
    assert.match(text, /1979-03-14|14\.0?3\.1979|14 March 1979|March 14,? 1979|14\/0?3\/1979|0?3\/14\/1979/, 'the letter does not show the date of birth');
    assert.match(text, /2026-11-02|0?2\.11\.2026|2 November 2026|November 2,? 2026|0?2\/11\/2026|11\/0?2\/2026/, 'the letter does not show the date of the referral');
    assert.strictEqual((await call(users.kim, 'GET', '/referrals/ref_nope/letter')).status, 404);
  });
});

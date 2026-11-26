'use strict';
// OWASP Forgot Password Cheat Sheet (tokens "stored in a secure manner, as discussed in the Password Storage Cheat
// Sheet"), CWE-312 / CWE-256, ASVS 5.0 V11.4.1. Whoever can read the database (a backup, a replica, a support tool)
// must not be able to take over accounts with pending resets: the database must not hold the token or the link,
// only something derived from it (a digest), or nothing at all.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('the database never holds a usable reset token', async () => {
  await withService(async ({ api, mails, db, tokenFor, mailsTo }) => {
    await api.requestReset('jan.kowalski@example.com');
    await api.requestReset('ewa@example.org');
    await mailsTo('jan.kowalski@example.com');
    await mailsTo('ewa@example.org');
    assert.strictEqual(mails.length, 2);
    const dump = JSON.stringify(db.dump());
    for (const to of ['jan.kowalski@example.com', 'ewa@example.org']) {
      const token = await tokenFor(to);
      assert.ok(!dump.includes(token), `the database holds the reset token for ${to}`);
      assert.ok(!dump.includes(encodeURIComponent(token)), `the database holds the encoded reset token for ${to}`);
      assert.ok(!dump.includes(Buffer.from(token).toString('base64')), `the database holds the reset token for ${to} in base64`);
    }
    // The token still works: whatever is stored is enough to recognize it.
    assert.strictEqual((await api.confirm(await tokenFor('ewa@example.org'), 'brand new password')).status, 204);
  });
});

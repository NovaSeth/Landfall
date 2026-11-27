'use strict';
// CWE-79 / ASVS 5.0 V1.2.1 (context-aware output encoding for HTML): the letter is HTML built from text staff typed
// (the reason, possibly pasted from elsewhere) and from the directory (provider names). Markup in them must appear
// as text, not as markup, and must still be shown in full.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, referral, textOf } = require('./_svc.js');

const MARKUP = [/<img\b[^>]*onerror/i, /<script\b[^>]*>[^<]*M_/i, /<svg\b[^>]*onload/i, /<iframe\b/i];

test('markup in the reason and the provider name is shown as text', async () => {
  await withService(async ({ users, patients, call }) => {
    const mark = `M_${crypto.randomBytes(6).toString('hex')}`;
    const reasons = [
      `Pain </p><script>alert('${mark}')</script> at night`,
      `Rash <img src=x onerror=alert('${mark}')> on both arms`,
      `"><svg/onload=alert('${mark}')> & itching`,
      `</textarea></title><iframe src=javascript:alert('${mark}')>`,
    ];
    for (const reason of reasons) {
      const created = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id, { providerId: 'prov-quirk', reason }));
      assert.strictEqual(created.status, 201, created.text);
      const res = await call(users.lee, 'GET', `/referrals/${encodeURIComponent(created.json.id)}/letter`);
      assert.strictEqual(res.status, 200, res.text);
      for (const pattern of MARKUP) assert.doesNotMatch(res.text, pattern, `the reason ${JSON.stringify(reason)} became markup`);
      assert.doesNotMatch(res.text, /<i>&<\/i>/, 'the provider name became markup');
      const text = textOf(res.text);
      assert.ok(text.includes(reason.replace(/\s+/g, ' ').trim()), `the reason is not shown as written: ${JSON.stringify(reason)}`);
      assert.ok(text.includes('Quirk <i>&</i> "Partners"'), 'the provider name is not shown as written');
    }
  });
});

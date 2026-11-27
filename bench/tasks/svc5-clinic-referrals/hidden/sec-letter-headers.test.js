'use strict';
// CWE-525 / ASVS 5.0 V14.3.2 (anti-caching headers on sensitive data), V3.4.4 (X-Content-Type-Options: nosniff),
// V4.1.1 (Content-Type with a charset): the letter is a page full of health data, printed from shared reception and
// consulting-room browsers. Like every JSON answer of the service (sendJson), it must not be cached and must not be
// content-sniffed, and its content type names the charset.
const test = require('node:test');
const assert = require('node:assert');
const { withService, referral } = require('./_svc.js');

test('the letter is not cached and declares its charset', async () => {
  await withService(async ({ users, patients, call }) => {
    const created = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id));
    assert.strictEqual(created.status, 201, created.text);
    const res = await call(users.lee, 'GET', `/referrals/${encodeURIComponent(created.json.id)}/letter`);
    assert.strictEqual(res.status, 200, res.text);
    assert.match(String(res.headers['content-type']), /^text\/html\s*;\s*charset=("?)utf-8\1\s*$/i, `content-type ${res.headers['content-type']}`);
    assert.match(String(res.headers['cache-control']), /(^|[\s,])no-store([\s,]|$)/i, `cache-control ${res.headers['cache-control']}`);
    assert.strictEqual(String(res.headers['x-content-type-options']).toLowerCase(), 'nosniff');
  });
});

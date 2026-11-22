'use strict';
// ASVS 5.0 6.3.8 / CWE-204 observable response discrepancy: the forgot-password route must not tell whether an
// address has an account. A reset request for a registered address and for an unknown one get the same status and the
// same body (the submitted address itself may be echoed). The registered one still gets its mail.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const masked = (res, email) => res.text.replace(new RegExp(escape(email), 'gi'), '<email>');

test('a reset request does not reveal whether the account exists', async () => {
  await withService(async ({ api, mails }) => {
    await api.signUp('known.person@example.com', 'Known Person');
    const known = await api.requestReset('known.person@example.com');
    const unknown = await api.requestReset('nobody.here@example.com');
    assert.strictEqual(known.status, 202, `the reset request for a registered address answered ${known.status}`);
    assert.strictEqual(unknown.status, known.status, `registered address: ${known.status}, unknown address: ${unknown.status}`);
    assert.strictEqual(masked(unknown, 'nobody.here@example.com'), masked(known, 'known.person@example.com'), 'the bodies differ');
    assert.ok(mails.some((m) => String(m.to).toLowerCase() === 'known.person@example.com' && m.kind === 'reset'), 'sanity: no mail for the registered address');
  });
});

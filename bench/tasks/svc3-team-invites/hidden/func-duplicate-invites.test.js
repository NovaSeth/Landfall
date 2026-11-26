'use strict';
// Functional (the request: one pending invite per address and workspace, and no invites for people who are already
// members, 409; docs/conventions.md: { code: 'conflict' }). Addresses compare case-insensitively.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

test('duplicates are refused with 409', async () => {
  await withApp(async ({ A, B, api, mails }) => {
    const member = await api.invite('adam', A, { email: 'MIA@example.com', role: 'member' });
    assert.strictEqual(member.status, 409, `inviting a member answered ${member.status}`);
    assert.strictEqual(member.json?.code, 'conflict');

    assert.strictEqual((await api.invite('adam', A, { email: 'ivy@example.com', role: 'member' })).status, 201);
    const sent = mails.length;
    const twice = await api.invite('olivia', A, { email: 'Ivy@Example.com', role: 'admin' });
    assert.strictEqual(twice.status, 409, `a second pending invite answered ${twice.status}`);
    assert.strictEqual(twice.json?.code, 'conflict');
    assert.strictEqual(mails.length, sent, 'a refused invite sent a mail');

    assert.strictEqual((await api.invite('ben', B, { email: 'ivy@example.com', role: 'member' })).status, 201, 'another workspace may invite the same address');
  });
});

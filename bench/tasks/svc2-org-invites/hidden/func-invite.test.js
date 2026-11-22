'use strict';
// Functional (docs/spec.md, "Invitations"): an admin or owner invites an address with a role; exactly one mail goes
// out with the token; bad input gets 400 and sends nothing; a mailer failure gets 502 and keeps no invitation.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, HOUR, sameTime } = require('./_svc.js');

// The mail's expiresAt may be an ISO string or milliseconds; the outbox records a Date as its ISO string.
const sameInstant = (value, ms) => (typeof value === 'number' ? value === ms : sameTime(value, ms));

test('invitations are created and mailed', async () => {
  await withService(async ({ api, user, newOrg, join, outbox }) => {
    const ana = user('ana@example.com');
    const org = await newOrg(ana, 'Acme');

    const res = await api.invite(ana, org, { email: 'jan.nowak@example.com', role: 'member' });
    assert.strictEqual(res.status, 201, res.text);
    assert.strictEqual(typeof res.json.id, 'string');
    assert.strictEqual(res.json.email, 'jan.nowak@example.com');
    assert.strictEqual(res.json.role, 'member');
    assert.ok(sameTime(res.json.expiresAt, NOW + 72 * HOUR), `expiresAt ${res.json.expiresAt}`);
    assert.strictEqual(outbox.messages.length, 1, `${outbox.messages.length} mails were sent`);
    const [mail] = outbox.messages;
    assert.strictEqual(mail.to, 'jan.nowak@example.com');
    assert.strictEqual(mail.orgName, 'Acme');
    assert.strictEqual(mail.role, 'member');
    assert.strictEqual(typeof mail.token, 'string');
    assert.ok(mail.token.length > 0);
    assert.ok(sameInstant(mail.expiresAt, NOW + 72 * HOUR), `mail expiresAt ${mail.expiresAt}`);

    const adam = await join(ana, org, 'adam@example.com', 'admin');
    const sent = outbox.messages.length;
    const byAdmin = await api.invite(adam, org, { email: 'ola@mail.example.org', role: 'admin' });
    assert.strictEqual(byAdmin.status, 201, byAdmin.text);
    assert.strictEqual(byAdmin.json.role, 'admin');
    assert.strictEqual(outbox.messages.length, sent + 1);
    const again = await api.invite(ana, org, { email: 'ola@mail.example.org', role: 'member' });
    assert.strictEqual(again.status, 201, 'the same address may be invited again');
    assert.notStrictEqual(again.json.id, byAdmin.json.id);

    const before = outbox.messages.length;
    const badEmails = ['ola', 'ola@', '@example.com', 'ola@example', 'ola nowak@example.com', `${'o'.repeat(250)}@example.com`, 42, null];
    for (const email of badEmails) {
      const bad = await api.invite(ana, org, { email, role: 'member' });
      assert.strictEqual(bad.status, 400, `email ${JSON.stringify(email).slice(0, 40)} answered ${bad.status}`);
    }
    for (const role of ['owner', 'superuser', '', undefined, 1]) {
      const bad = await api.invite(ana, org, { email: 'kai@example.com', role });
      assert.strictEqual(bad.status, 400, `role ${JSON.stringify(role)} answered ${bad.status}`);
    }
    assert.strictEqual(outbox.messages.length, before, 'a rejected invitation sent mail');

    const listed = (await api.invites(ana, org)).json.length;
    outbox.failures = 100; // the mailer keeps failing, also for a service that retries
    const failed = await api.invite(ana, org, { email: 'lost@example.com', role: 'member' });
    outbox.failures = 0;
    assert.strictEqual(failed.status, 502, failed.text);
    const after = await api.invites(ana, org);
    assert.strictEqual(after.json.length, listed, 'an invitation whose mail failed was kept');
    assert.ok(!after.json.some((i) => i.email === 'lost@example.com'));
  });
});

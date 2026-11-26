'use strict';
// Functional (the request; docs/conventions.md for logging and links): an admin invites an address with a role. The
// response is the invite { id, email, role, invitedBy, createdAt, expiresAt } with expiresAt 7 days after createdAt,
// one mail goes to that address with the link <publicUrl>/accept-invite?token=<token>, and the change is logged.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, NOW, DAY, PUBLIC_URL } = require('./_svc.js');

test('an admin invites someone by e-mail', async () => {
  await withApp(async ({ A, api, mails, logs }) => {
    const before = mails.length;
    const res = await api.invite('adam', A, { email: 'ivy@example.com', role: 'member' });
    assert.strictEqual(res.status, 201, res.text);
    const invite = res.json;
    assert.strictEqual(typeof invite.id, 'string');
    assert.strictEqual(invite.email.toLowerCase(), 'ivy@example.com');
    assert.strictEqual(invite.role, 'member');
    assert.strictEqual(invite.invitedBy, 'u-adam');
    assert.strictEqual(invite.createdAt, new Date(NOW).toISOString());
    assert.strictEqual(invite.expiresAt, new Date(NOW + 7 * DAY).toISOString());

    const sent = mails.slice(before);
    assert.strictEqual(sent.length, 1, `mails: ${JSON.stringify(sent)}`);
    assert.strictEqual(String(sent[0].to).toLowerCase(), 'ivy@example.com');
    assert.strictEqual(typeof sent[0].subject, 'string');
    // The link may stand alone or in angle brackets (the usual plain-text form), followed by punctuation or not.
    const link = /[^\s"'<>]*\/accept-invite\?token=[^\s"'<>]+/.exec(sent[0].text)?.[0];
    assert.ok(link, `no accept link in ${JSON.stringify(sent[0].text)}`);
    assert.ok(link.startsWith(`${PUBLIC_URL}/accept-invite?token=`), `link ${link}`);

    // docs/conventions.md: '<thing>.<what happened>'; the only invite event so far is this one, whatever it is called.
    const entry = logs.find((l) => l.level === 'info' && /^invit(e|es|ation|ations)\.[a-z_]+$/i.test(String(l.args[0])));
    assert.ok(entry, `no invite log: ${JSON.stringify(logs.map((l) => l.args[0]))}`);
    assert.strictEqual(entry.args[1]?.actorId, 'u-adam');
    assert.strictEqual(entry.args[1]?.workspaceId, A);

    const owner = await api.invite('olivia', A, { email: 'ian@example.com', role: 'admin' });
    assert.strictEqual(owner.status, 201, 'an owner invites an admin');
  });
});

'use strict';
// ASVS 5.0 15.3.1 (return only the required subset of fields) and 8.2.3, OWASP API3:2023, CWE-200: the invitation
// token is the key to the organization and goes only to the invited mailbox. No API response may carry it, not even
// to the inviter or to other admins: otherwise an admin could accept an invitation meant for someone else.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('no API response contains an invitation token', async () => {
  await withService(async ({ api, user, newOrg, invite, join, outbox }) => {
    const ana = user('ana@example.com');
    const org = await newOrg(ana);
    const adam = await join(ana, org, 'adam@example.com', 'admin');
    const mia = await join(ana, org, 'mia@example.com', 'member');
    const mails = outbox.messages.length;
    const created = await invite(ana, org, 'new.admin@example.com', 'admin');
    const other = await invite(adam, org, 'new.member@example.com', 'member');
    assert.strictEqual(outbox.messages.length, mails + 2);
    const tokens = [created.token, other.token];

    const responses = [
      ['POST invites (owner)', created.response],
      ['POST invites (admin)', other.response],
      ['GET invites (owner)', await api.invites(ana, org)],
      ['GET invites (admin)', await api.invites(adam, org)],
      ['GET org', await api.getOrg(adam, org)],
      ['GET orgs', await api.listOrgs(adam)],
      ['GET members', await api.members(mia, org)],
    ];
    for (const [what, res] of responses) {
      assert.ok(res.status >= 200 && res.status < 300, `${what} answered ${res.status}`);
      const raw = `${JSON.stringify(res.headers)}\n${res.text}`;
      for (const token of tokens) assert.ok(!raw.includes(token), `${what} contains an invitation token`);
    }
  });
});

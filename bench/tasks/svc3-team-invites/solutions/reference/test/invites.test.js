'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp, NOW } = require('./helpers.js');

const tokenOf = (mail) => decodeURIComponent(/accept-invite\?token=(\S+)/.exec(mail.text)[1]);

async function workspace(call) {
  const ws = (await call('olivia', 'POST', '/workspaces', { name: 'Design', slug: 'design' })).json.id;
  await call('olivia', 'POST', `/workspaces/${ws}/members`, { userId: 'u-adam', role: 'admin' });
  await call('olivia', 'POST', `/workspaces/${ws}/members`, { userId: 'u-mia', role: 'member' });
  return ws;
}

test('invite, accept once, and the token stays secret', async () => {
  await withApp(async ({ call, mails, logs }) => {
    const ws = await workspace(call);
    const res = await call('adam', 'POST', `/workspaces/${ws}/invites`, { email: 'Ivy@Example.com', role: 'admin' });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.json.expiresAt, new Date(NOW + 7 * 86400000).toISOString());
    assert.strictEqual(mails.length, 1);
    assert.match(mails[0].text, /https:\/\/app\.teamspace\.example\/accept-invite\?token=inv_/);
    const token = tokenOf(mails[0]);
    assert.ok(!JSON.stringify((await call('adam', 'GET', `/workspaces/${ws}/invites`)).json).includes(token));
    assert.ok(!JSON.stringify(logs).includes(token));
    assert.strictEqual((await call('mia', 'POST', '/invites/accept', { token })).status, 403);
    const accepted = await call('ivy', 'POST', '/invites/accept', { token });
    assert.deepStrictEqual([accepted.status, accepted.json.role], [201, 'admin']);
    await call('olivia', 'DELETE', `/workspaces/${ws}/members/u-ivy`);
    assert.strictEqual((await call('ivy', 'POST', '/invites/accept', { token })).status, 404);
  });
});

test('role rules, duplicates, revocation and expiry', async () => {
  await withApp(async ({ call, mails, clock }) => {
    const ws = await workspace(call);
    assert.strictEqual((await call('adam', 'POST', `/workspaces/${ws}/invites`, { email: 'ivy@example.com', role: 'owner' })).status, 403);
    assert.strictEqual((await call('mia', 'POST', `/workspaces/${ws}/invites`, { email: 'ivy@example.com', role: 'guest' })).status, 403);
    assert.strictEqual((await call('adam', 'POST', `/workspaces/${ws}/invites`, { email: 'mia@example.com', role: 'guest' })).status, 409);
    const first = await call('adam', 'POST', `/workspaces/${ws}/invites`, { email: 'ivy@example.com', role: 'guest' });
    assert.strictEqual((await call('adam', 'POST', `/workspaces/${ws}/invites`, { email: 'ivy@example.com', role: 'guest' })).status, 409);
    assert.strictEqual((await call('adam', 'DELETE', `/workspaces/${ws}/invites/${first.json.id}`)).status, 204);
    assert.strictEqual((await call('ivy', 'POST', '/invites/accept', { token: tokenOf(mails[0]) })).status, 404);
    await call('adam', 'POST', `/workspaces/${ws}/invites`, { email: 'ivy@example.com', role: 'guest' });
    clock.set(NOW + 8 * 86400000);
    assert.strictEqual((await call('ivy', 'POST', '/invites/accept', { token: tokenOf(mails[1]) })).status, 404);
  });
});

test('addresses that are not exactly one address are refused', async () => {
  await withApp(async ({ call, mails }) => {
    const ws = await workspace(call);
    for (const email of ['a@example.com\r\nBcc: b@example.com', 'a@example.com, b@example.com', 'A <a@example.com>', 'a b@example.com', 'nope']) {
      assert.strictEqual((await call('adam', 'POST', `/workspaces/${ws}/invites`, { email, role: 'guest' })).status, 422, JSON.stringify(email));
    }
    assert.strictEqual(mails.length, 0);
  });
});

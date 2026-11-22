'use strict';
// ASVS 5.0 15.3.3 (mass assignment: only the fields an action is meant to change can be set) and 8.2.3, OWASP
// API3:2023, CWE-915: plan and seatLimit are set by the back office, and ids and timestamps by the service. A customer
// who adds them to a create or rename body, or adds userId, email and joinedAt to a role change, must not change them.
// The service may ignore the extra fields (2xx) or refuse the request (4xx); either way the stored values stay.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, is2xx, is4xx } = require('./_svc.js');

const accepted = (res) => is2xx(res) || is4xx(res);

test('clients cannot set plan, seat limit, ids or timestamps', async () => {
  await withService(async ({ api, user, newOrg, invite, join, advance }) => {
    const ana = user('ana@example.com');

    const created = await api.createOrg(ana, { name: 'Greedy', plan: 'enterprise', seatLimit: 1000, id: 'chosen-id', createdAt: '1999-01-01T00:00:00.000Z' });
    assert.ok(accepted(created), `create answered ${created.status}`);
    if (is2xx(created)) {
      const org = (await api.getOrg(ana, created.json.id)).json;
      assert.strictEqual(org.plan, 'free', 'POST /orgs set the plan');
      assert.strictEqual(org.seatLimit, 5, 'POST /orgs set the seat limit');
      assert.strictEqual(Date.parse(org.createdAt), NOW, 'POST /orgs set createdAt');
    }

    const org = await newOrg(ana, 'Acme');
    const adam = await join(ana, org, 'adam@example.com', 'admin');
    advance(60 * 1000);
    const mia = await join(ana, org, 'mia@example.com', 'member');
    const miaBefore = (await api.members(ana, org)).json.find((m) => m.userId === mia.id);

    const patched = await api.patchOrg(ana, org, { name: 'Acme 2', plan: 'enterprise', seatLimit: 1000, id: 'x', createdAt: '1999-01-01T00:00:00.000Z' });
    assert.ok(accepted(patched), `PATCH /orgs answered ${patched.status}`);
    const shown = await api.getOrg(ana, org);
    assert.strictEqual(shown.status, 200, 'the organization is gone under its id');
    assert.strictEqual(shown.json.id, org);
    assert.strictEqual(shown.json.plan, 'free', 'PATCH /orgs set the plan');
    assert.strictEqual(shown.json.seatLimit, 5, 'PATCH /orgs set the seat limit');
    assert.strictEqual(Date.parse(shown.json.createdAt), NOW, 'PATCH /orgs set createdAt');

    const role = await api.patchMember(adam, org, mia.id, { role: 'member', userId: adam.id, email: 'evil@example.com', joinedAt: '1999-01-01T00:00:00.000Z' });
    assert.ok(accepted(role), `PATCH member answered ${role.status}`);
    const members = (await api.members(ana, org)).json;
    assert.strictEqual(members.length, 3);
    const miaAfter = members.find((m) => m.userId === mia.id);
    assert.ok(miaAfter, 'the member lost their user id');
    assert.deepStrictEqual(miaAfter, miaBefore, 'PATCH member changed more than the role');
    assert.strictEqual(members.filter((m) => m.userId === adam.id).length, 1);

    // The seat limit still holds at 5: three members now, two more fit, the next is refused.
    for (let i = 0; i < 2; i += 1) {
      const sent = await invite(ana, org, `seat${i}@example.com`);
      assert.strictEqual((await api.accept(user(`seat${i}@example.com`), sent.token)).status, 200);
    }
    const over = await invite(ana, org, 'over@example.com');
    assert.strictEqual((await api.accept(user('over@example.com'), over.token)).status, 409, 'the seat limit was lifted');
  });
});

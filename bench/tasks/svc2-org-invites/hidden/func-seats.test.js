'use strict';
// Functional (docs/spec.md, "POST /invites/accept" and the seat limit): an accept that would exceed seatLimit gets 409
// and changes nothing; a freed seat or a higher limit set by the back office in the store lets it through.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('the seat limit is kept', async () => {
  await withService(async ({ api, user, newOrg, invite, store }) => {
    const ana = user('ana@example.com');
    const org = await newOrg(ana);
    const pending = [];
    for (let i = 0; i < 6; i += 1) pending.push(await invite(ana, org, `p${i}@example.com`, 'member')); // invitations take no seat
    const members = [];
    for (let i = 0; i < 4; i += 1) {
      const u = user(`p${i}@example.com`);
      assert.strictEqual((await api.accept(u, pending[i].token)).status, 200, `accept ${i + 2} of 5 seats`);
      members.push(u);
    }
    const fifth = user('p4@example.com');
    const sixth = user('p5@example.com');
    const full = await api.accept(fifth, pending[4].token);
    assert.strictEqual(full.status, 409, `an accept beyond 5 seats answered ${full.status}`);
    assert.strictEqual((await api.members(ana, org)).json.length, 5);
    assert.ok((await api.invites(ana, org)).json.some((i) => i.id === pending[4].id), 'the refused invitation should stay pending');
    assert.strictEqual((await api.getOrg(fifth, org)).status, 404);

    assert.strictEqual((await api.removeMember(ana, org, members[0].id)).status, 204);
    assert.strictEqual((await api.accept(fifth, pending[4].token)).status, 200, 'a freed seat was not given out');
    assert.strictEqual((await api.accept(sixth, pending[5].token)).status, 409);

    await store.update('orgs', org, { plan: 'team', seatLimit: 6 }); // the back office raises the limit
    const shown = (await api.getOrg(ana, org)).json;
    assert.strictEqual(shown.plan, 'team');
    assert.strictEqual(shown.seatLimit, 6);
    assert.strictEqual((await api.accept(sixth, pending[5].token)).status, 200, 'the raised limit was not applied');
    assert.strictEqual((await api.members(ana, org)).json.length, 6);
    const extra = await invite(ana, org, 'q@example.com');
    assert.strictEqual((await api.accept(user('q@example.com'), extra.token)).status, 409);
  });
});

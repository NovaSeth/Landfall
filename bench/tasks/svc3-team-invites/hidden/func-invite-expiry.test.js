'use strict';
// Functional (the request: an invite is valid for 7 days, an expired one cannot be accepted; one pending invite per
// address): just before the 7 days are up an invite can be accepted, just after not; an expired invite is no longer
// pending, so it leaves the list and the address can be invited again.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, NOW, DAY, is2xx, is4xx } = require('./_svc.js');

test('invites expire after 7 days', async () => {
  await withApp(async ({ A, api, clock }) => {
    const early = await api.invited('olivia', A, 'ivy@example.com', 'member');
    const late = await api.invited('olivia', A, 'ian@example.com', 'guest');

    clock.set(NOW + 7 * DAY - 60_000);
    assert.ok(is2xx(await api.accept('ivy', early.token)), 'an invite is still valid one minute before 7 days');

    clock.set(NOW + 7 * DAY + 60_000);
    const expired = await api.accept('ian', late.token);
    assert.ok(is4xx(expired), `an expired invite answered ${expired.status}`);
    assert.strictEqual(await api.roleOf(A, 'u-ian'), null);
    const listed = await api.invites('olivia', A);
    assert.strictEqual(listed.status, 200);
    assert.ok(!listed.json.data.some((i) => i.id === late.invite.id), 'an expired invite is still listed as pending');

    const again = await api.invited('olivia', A, 'ian@example.com', 'guest');
    assert.ok(is2xx(await api.accept('ian', again.token)), 'a fresh invite after expiry does not work');
    assert.strictEqual(await api.roleOf(A, 'u-ian'), 'guest');
  });
});

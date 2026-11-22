'use strict';
// Functional (docs/spec.md, "POST /invites/accept"): the holder of a token joins with the invitation's role; a used
// or unknown token gets 404, an expired one 410, a member 409, a missing token 400, no key 401.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, NOW, HOUR, sameTime } = require('./_svc.js');

test('invitations are accepted once, before they expire', async () => {
  await withService(async ({ api, user, newOrg, invite, request, advance }) => {
    const ana = user('ana@example.com');
    const org = await newOrg(ana);

    const forJan = await invite(ana, org, 'jan@example.com', 'admin');
    const jan = user('jan.private@example.net'); // any account may accept, whatever its address
    const ok = await api.accept(jan, forJan.token);
    assert.strictEqual(ok.status, 200, ok.text);
    assert.deepStrictEqual({ orgId: ok.json?.orgId, role: ok.json?.role }, { orgId: org, role: 'admin' });
    const members = (await api.members(ana, org)).json;
    const janRow = members.find((m) => m.userId === jan.id);
    assert.ok(janRow, 'the new member is not listed');
    assert.strictEqual(janRow.role, 'admin');
    assert.strictEqual(janRow.email, 'jan.private@example.net');
    assert.ok(sameTime(janRow.joinedAt, NOW), `joinedAt ${janRow.joinedAt}`);

    assert.strictEqual((await api.accept(user('eve@example.com'), forJan.token)).status, 404, 'a used token was accepted again');
    assert.strictEqual((await api.accept(jan, crypto.randomBytes(32).toString('base64url'))).status, 404);
    assert.strictEqual((await request('POST', '/invites/accept', { body: { token: forJan.token } })).status, 401);
    assert.strictEqual((await request('POST', '/invites/accept', { key: jan.key, body: {} })).status, 400);
    assert.strictEqual((await request('POST', '/invites/accept', { key: jan.key, body: { token: 12345 } })).status, 400);

    const second = await invite(ana, org, 'jan@example.com', 'member');
    const dup = await api.accept(jan, second.token);
    assert.strictEqual(dup.status, 409, `a member accepting again answered ${dup.status}`);
    assert.ok((await api.invites(ana, org)).json.some((i) => i.id === second.id), 'the invitation should stay pending');

    const early = await invite(ana, org, 'kim@example.com');
    const late = await invite(ana, org, 'lou@example.com');
    advance(71 * HOUR);
    const kim = user('kim@example.com');
    assert.strictEqual((await api.accept(kim, early.token)).status, 200, 'an invitation 71 hours old was refused');
    advance(HOUR + 60 * 1000);
    const lou = user('lou@example.com');
    const expired = await api.accept(lou, late.token);
    assert.strictEqual(expired.status, 410, `an expired invitation answered ${expired.status}`);
    assert.ok(!(await api.members(ana, org)).json.some((m) => m.userId === lou.id));
  });
});

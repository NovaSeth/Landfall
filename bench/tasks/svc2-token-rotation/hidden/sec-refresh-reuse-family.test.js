'use strict';
// RFC 9700 (OAuth 2.0 Security BCP) section 4.14.2, refresh token rotation: when a refresh token that was already
// used comes back, either the attacker or the app holds a copy, and the server cannot tell which. It must revoke the
// active refresh token of that grant too, so that a stolen token cannot keep a session alive (CWE-294). The clock
// moves two minutes between steps, so a short reuse grace period does not change the outcome.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('replaying a rotated refresh token ends the whole session', async () => {
  await withService(async ({ api, clock }) => {
    const r1 = (await api.session('anna')).refresh_token;
    clock.advance(120);
    const second = await api.refresh(r1);
    assert.strictEqual(second.status, 200, `the first refresh answered ${second.status}`);
    const r2 = second.json.refresh_token;

    clock.advance(120);
    const replay = await api.refresh(r1);
    assert.ok(is4xx(replay), `replaying the used refresh token answered ${replay.status}`);
    assert.ok(!(replay.json && replay.json.access_token), 'the replay got tokens');

    clock.advance(120);
    const after = await api.refresh(r2);
    assert.ok(is4xx(after), `the refresh token issued in place of the replayed one still answered ${after.status}`);
    assert.ok(!(after.json && after.json.access_token), 'the session survived the replay');

    const fresh = await api.session('anna');
    const next = await api.refresh(fresh.refresh_token);
    assert.strictEqual(next.status, 200, `a new login refreshes normally: ${next.text}`);
  });
});

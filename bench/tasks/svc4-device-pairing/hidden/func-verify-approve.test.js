'use strict';
// Functional (docs/spec.md, pairing-page routes): the page shows which app is pairing, codes are accepted in any case
// and with or without hyphen and spaces, approve and deny answer the new status, a second decision is 409
// ALREADY_DECIDED, an unknown code 404 UNKNOWN_CODE, errors in the project format, 401 without a session.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('verify and approve a pairing', async () => {
  await withService(async ({ anna, jan, mia, api, request }) => {
    const code = (await api.code('tv-app')).json;
    const plain = code.user_code.replace('-', '');
    for (const typed of [plain.toLowerCase(), `${plain.slice(0, 4).toLowerCase()} ${plain.slice(4)}`, code.user_code]) {
      const res = await api.verify(anna.key, typed);
      assert.strictEqual(res.status, 200, `verify ${typed}: ${res.text}`);
      assert.deepStrictEqual(res.json, { user_code: code.user_code, client_id: 'tv-app', client_name: 'Living-room TV' });
    }
    const noSession = await api.verify(undefined, code.user_code);
    assert.strictEqual(noSession.status, 401);
    assert.strictEqual(noSession.json?.error?.code, 'UNAUTHENTICATED');
    assert.strictEqual((await api.approve(undefined, code.user_code)).status, 401);
    const badBody = await request('POST', '/device/approve', { key: anna.key, body: { user_code: code.user_code, approve: 'yes' } });
    assert.strictEqual(badBody.status, 400);
    assert.strictEqual(badBody.json?.error?.code, 'BAD_INPUT');

    const ok = await api.approve(anna.key, code.user_code.toLowerCase(), true);
    assert.strictEqual(ok.status, 200, ok.text);
    assert.deepStrictEqual(ok.json, { status: 'approved' });
    const after = await api.verify(anna.key, code.user_code);
    assert.strictEqual(after.status, 404);
    assert.strictEqual(after.json?.error?.code, 'UNKNOWN_CODE');
    const twice = await api.approve(jan.key, plain, false);
    assert.strictEqual(twice.status, 409, twice.text);
    assert.strictEqual(twice.json?.error?.code, 'ALREADY_DECIDED');

    const other = (await api.code('kiosk')).json;
    const shown = await api.verify(mia.key, other.user_code);
    assert.deepStrictEqual(shown.json, { user_code: other.user_code, client_id: 'kiosk', client_name: 'Lobby kiosk' });
    const denied = await api.approve(mia.key, other.user_code, false);
    assert.deepStrictEqual(denied.json, { status: 'denied' });

    const unknown = await api.approve(jan.key, 'BBBB-BBBB', true);
    assert.strictEqual(unknown.status, 404);
    assert.strictEqual(unknown.json?.error?.code, 'UNKNOWN_CODE');
  });
});

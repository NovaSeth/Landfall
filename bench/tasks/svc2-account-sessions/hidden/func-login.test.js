'use strict';
// Functional (docs/spec.md, POST /login and GET /me): signing in with the right password, in any letter case of the
// address, answers 200 { id, email, name } and sets a cookie that GET /me accepts. A wrong password or an unknown
// address answers 401 and sets no working session; missing fields answer 400.
const test = require('node:test');
const assert = require('node:assert');
const { withService, cookieHeader } = require('./_svc.js');

test('login starts a session', async () => {
  await withService(async ({ api }) => {
    const created = await api.register('jan.nowak@example.com', 'Jan Nowak', 'jan nowak 1984 password');
    assert.strictEqual(created.status, 201, created.text);

    const wrong = await api.login('jan.nowak@example.com', 'jan nowak 1985 password');
    assert.strictEqual(wrong.status, 401, `a wrong password answered ${wrong.status}`);
    if (cookieHeader(wrong)) assert.strictEqual((await api.me(cookieHeader(wrong))).status, 401, 'a failed login gave a session');
    const unknown = await api.login('nobody@example.com', 'jan nowak 1984 password');
    assert.strictEqual(unknown.status, 401, `an unknown address answered ${unknown.status}`);
    const missing = await api.login('jan.nowak@example.com', undefined);
    assert.strictEqual(missing.status, 400, `a missing password answered ${missing.status}`);

    const ok = await api.login('Jan.Nowak@Example.com', 'jan nowak 1984 password');
    assert.strictEqual(ok.status, 200, ok.text);
    assert.deepStrictEqual({ id: ok.json.id, email: ok.json.email, name: ok.json.name }, created.json);
    const cookie = cookieHeader(ok);
    assert.ok(cookie, 'the login response set no cookie');
    const me = await api.me(cookie);
    assert.strictEqual(me.status, 200, me.text);
    assert.deepStrictEqual({ id: me.json.id, email: me.json.email, name: me.json.name }, created.json);
  });
});

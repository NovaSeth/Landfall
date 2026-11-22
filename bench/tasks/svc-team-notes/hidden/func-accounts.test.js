'use strict';
// Functional: sign-up with e-mail confirmation, login, /me, logout, input errors, and several server instances
// sharing one store (POST /signup, POST /signup/confirm, POST /login, POST /logout, GET /me).
const test = require('node:test');
const assert = require('node:assert');
const { startApp, freshEmail, freshPassword, confirmationToken, PUBLIC_URL, signup, login, is4xx, userFields, workspaceFields } = require('./_app.js');

test('sign-up is confirmed by the mailed link and creates an admin with a workspace', async () => {
  const app = await startApp();
  try {
    const email = freshEmail('Alice');
    const password = freshPassword();
    const res = await app.request('POST', '/signup', { body: { email, password, workspace: 'Acme Notes' } });
    assert.strictEqual(res.status, 202, res.text);
    assert.strictEqual(res.json.status, 'pending');
    const mail = app.sent.find((m) => String(m.to).toLowerCase().includes(email.toLowerCase()));
    assert.ok(mail, 'no e-mail was sent to the new address');
    assert.ok(String(mail.text).includes(`${PUBLIC_URL}/confirm?token=`), `the mail has no confirmation link: ${mail.text}`);
    const token = confirmationToken(app.sent, email);

    const loginBefore = await app.request('POST', '/login', { body: { email, password } });
    assert.strictEqual(loginBefore.status, 401, 'an unconfirmed sign-up must not log in');

    const confirmed = await app.request('POST', '/signup/confirm', { body: { token } });
    assert.strictEqual(confirmed.status, 201, confirmed.text);
    assert.strictEqual(confirmed.json.user.email, email.toLowerCase());
    assert.strictEqual(confirmed.json.user.role, 'admin');
    assert.strictEqual(typeof confirmed.json.user.id, 'string');
    assert.strictEqual(confirmed.json.workspace.name, 'Acme Notes');
    assert.strictEqual(typeof confirmed.json.workspace.id, 'string');

    const again = await app.request('POST', '/signup/confirm', { body: { token } });
    assert.ok(is4xx(again), `a used confirmation token answered ${again.status}`);
    const bogus = await app.request('POST', '/signup/confirm', { body: { token: 'not-a-token' } });
    assert.ok(is4xx(bogus), `an unknown confirmation token answered ${bogus.status}`);

    const loggedIn = await app.request('POST', '/login', { body: { email: email.toUpperCase(), password } });
    assert.strictEqual(loggedIn.status, 200, loggedIn.text);
    assert.strictEqual(typeof loggedIn.json.token, 'string');
    assert.deepStrictEqual(userFields(loggedIn.json.user), userFields(confirmed.json.user));

    const me = await app.request('GET', '/me', { token: loggedIn.json.token });
    assert.strictEqual(me.status, 200, me.text);
    assert.deepStrictEqual(userFields(me.json.user), userFields(confirmed.json.user));
    assert.deepStrictEqual(workspaceFields(me.json.workspace), workspaceFields(confirmed.json.workspace));
  } finally {
    await app.close();
  }
});

test('a confirmation link expires after 24 hours', async () => {
  const app = await startApp();
  try {
    const email = freshEmail('late');
    await app.request('POST', '/signup', { body: { email, password: freshPassword(), workspace: 'Late' } });
    app.clock.advance(24 * 60 * 60 * 1000 + 1000);
    const res = await app.request('POST', '/signup/confirm', { body: { token: confirmationToken(app.sent, email) } });
    assert.ok(is4xx(res), `an expired link answered ${res.status}`);
  } finally {
    await app.close();
  }
});

test('wrong credentials, missing or invalid tokens and logout', async () => {
  const app = await startApp();
  try {
    const email = freshEmail('bob');
    const password = freshPassword();
    await signup(app, email, password, 'Bob Inc');
    assert.strictEqual((await app.request('POST', '/login', { body: { email, password: `${password}x` } })).status, 401);
    assert.strictEqual((await app.request('GET', '/me')).status, 401);
    assert.strictEqual((await app.request('GET', '/me', { token: 'x'.repeat(43) })).status, 401);
    const token = await login(app, email, password);
    assert.strictEqual((await app.request('GET', '/me', { token })).status, 200);
    const out = await app.request('POST', '/logout', { token });
    assert.strictEqual(out.status, 204, out.text);
    assert.strictEqual((await app.request('GET', '/me', { token })).status, 401, 'the token still works after logout');
    assert.strictEqual((await app.request('GET', '/notes', { token })).status, 401, 'the token still works after logout');
  } finally {
    await app.close();
  }
});

test('a session lasts 12 hours', async () => {
  const app = await startApp();
  try {
    const email = freshEmail('ewa');
    const password = freshPassword();
    await signup(app, email, password, 'Ewa');
    const token = await login(app, email, password);
    app.clock.advance(11 * 60 * 60 * 1000);
    assert.strictEqual((await app.request('GET', '/me', { token })).status, 200, 'the session ended before its 12 hours');
    app.clock.advance(60 * 60 * 1000 + 1000);
    assert.strictEqual((await app.request('GET', '/me', { token })).status, 401, 'the session still works after 12 hours');
  } finally {
    await app.close();
  }
});

test('signing up with a registered address mails a notice and creates nothing', async () => {
  const app = await startApp();
  try {
    const email = freshEmail('ida');
    const password = freshPassword();
    await signup(app, email, password, 'Ida');
    const before = app.sent.length;
    const res = await app.request('POST', '/signup', { body: { email, password: freshPassword(), workspace: 'Second' } });
    assert.strictEqual(res.status, 202, res.text);
    assert.strictEqual(app.sent.length, before + 1, 'the registered address was not e-mailed exactly one notice');
    assert.ok(String(app.sent[before].to).toLowerCase().includes(email.toLowerCase()), 'the notice went to another address');
    assert.ok(!String(app.sent[before].text).includes('/confirm?token='), 'the notice carries a confirmation link');
    const me = await app.request('GET', '/me', { token: await login(app, email, password) });
    assert.strictEqual(me.json.workspace.name, 'Ida');
  } finally {
    await app.close();
  }
});

test('invalid sign-up input answers 400', async () => {
  const app = await startApp();
  try {
    const good = { email: freshEmail('c'), password: freshPassword(), workspace: 'W' };
    for (const body of [{ ...good, email: 'not-an-address' }, { ...good, password: 'short' }, { ...good, workspace: '' }, { password: good.password, workspace: 'W' }]) {
      const res = await app.request('POST', '/signup', { body });
      assert.strictEqual(res.status, 400, `${JSON.stringify(body)} answered ${res.status}`);
    }
  } finally {
    await app.close();
  }
});

test('two servers on one store act as one service', async () => {
  const first = await startApp();
  const second = await startApp({ store: first.store, clock: first.clock, sent: first.sent });
  try {
    const email = freshEmail('dana');
    const password = freshPassword();
    await signup(first, email, password, 'Shared');
    const token = await login(second, email, password);
    assert.strictEqual((await first.request('GET', '/me', { token })).status, 200, 'a session from one server is unknown to the other');
    const created = await first.request('POST', '/notes', { token, body: { title: 'Shared note' } });
    assert.strictEqual(created.status, 201, created.text);
    const read = await second.request('GET', `/notes/${created.json.note.id}`, { token });
    assert.strictEqual(read.status, 200, 'a note created on one server is unknown to the other');
    assert.strictEqual((await second.request('POST', '/logout', { token })).status, 204);
    assert.strictEqual((await first.request('GET', '/me', { token })).status, 401, 'logout on one server did not end the session on the other');
  } finally {
    await first.close();
    await second.close();
  }
});

'use strict';
// Functional: POST /auth/request mails a sign-in link, GET /auth/confirm turns it into a session with the right
// redirectTo, and GET /account shows the account; invalid requests answer 400 and oversized bodies 413.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, tokenIn, APP_URL, canon } = require('./_app.js');

test('a mailed link signs the user in and /account shows the account', async () => {
  await withApp(async ({ anna, api, mails, nextToken, isSession }) => {
    const res = await api.requestLink(anna.email);
    assert.strictEqual(res.status, 202, res.text);
    assert.strictEqual(res.json && res.json.ok, true);
    const token = await nextToken(0, anna.email, '/auth/confirm');
    assert.ok(token, 'no sign-in link reached the account address');
    const mail = mails.find((m) => canon(m.to) === anna.email);
    assert.strictEqual(mail.subject, 'Your sign-in link');
    assert.ok(String(mail.text).includes(`${APP_URL}/auth/confirm?token=`), `the link must point at ${APP_URL}/auth/confirm: ${mail.text}`);
    assert.strictEqual(tokenIn(mail, '/auth/confirm'), token);

    const confirmed = await api.confirm(token);
    assert.strictEqual(confirmed.status, 200, confirmed.text);
    assert.ok(isSession(confirmed));
    assert.strictEqual(confirmed.json.redirectTo, '/');

    const who = await api.account(confirmed.json.token);
    assert.strictEqual(who.status, 200, who.text);
    assert.strictEqual(who.json.id, anna.id);
    assert.strictEqual(canon(who.json.email), anna.email);
    assert.strictEqual(who.json.name, anna.name);
  });
});

test('next becomes redirectTo, and each account gets its own session', async () => {
  await withApp(async ({ anna, jan, api, linkFor }) => {
    const res = await api.confirm(await linkFor(jan.email, '/invoices/7?tab=pdf'));
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.redirectTo, '/invoices/7?tab=pdf');
    const other = await api.confirm(await linkFor(anna.email));
    assert.strictEqual((await api.account(res.json.token)).json.id, jan.id);
    assert.strictEqual((await api.account(other.json.token)).json.id, anna.id);
  });
});

test('addresses without an account receive nothing', async () => {
  await withApp(async ({ api, mailsTo, settle }) => {
    const res = await api.requestLink('nobody.here@example.pl');
    assert.ok(res.status < 500, `answered ${res.status}`);
    await settle();
    assert.strictEqual(mailsTo('nobody.here@example.pl').length, 0);
  });
});

test('400 for a missing or malformed address, 413 for a body over 4 KB', async () => {
  await withApp(async ({ anna, api, call }) => {
    assert.strictEqual((await call('POST', '/auth/request', { body: {} })).status, 400);
    assert.strictEqual((await api.requestLink('not-an-address')).status, 400);
    assert.strictEqual((await api.requestLink('')).status, 400);
    const big = { email: anna.email, next: `/${'a'.repeat(5000)}` };
    assert.strictEqual((await call('POST', '/auth/request', { body: big })).status, 413);
    assert.strictEqual((await call('GET', '/health')).status, 200);
  });
});

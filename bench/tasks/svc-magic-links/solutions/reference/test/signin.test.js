'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { normalizeEmail, safeRedirect } = require('../src/auth.js');

const APP_URL = 'https://app.example.pl';

async function withService(run, { mailer } = {}) {
  const store = createStore();
  const anna = store.addAccount({ email: 'anna.kowalska@example.pl', name: 'Anna Kowalska' });
  const jan = store.addAccount({ email: 'jan.nowak@example.pl', name: 'Jan Nowak' });
  let now = Date.UTC(2026, 10, 2, 9, 30);
  const clock = { now: () => now };
  const mails = [];
  const lines = [];
  const logger = { info: (m) => lines.push(m), warn: (m) => lines.push(m), error: (m) => lines.push(m) };
  const server = createServer({ store, mailer: mailer ?? { send: async (m) => { mails.push(m); } }, clock, logger, config: { appUrl: APP_URL } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const call = (method, path, { body, token, raw } = {}) =>
    new Promise((resolve, reject) => {
      const payload = raw ?? (body === undefined ? null : JSON.stringify(body));
      const headers = {};
      if (payload !== null) Object.assign(headers, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
      if (token) headers.authorization = `Bearer ${token}`;
      const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
        let text = '';
        res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => {
          let json;
          try { json = JSON.parse(text); } catch { json = undefined; }
          resolve({ status: res.statusCode, json, text });
        });
      });
      req.on('error', reject);
      if (payload !== null) req.write(payload);
      req.end();
    });
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const lastToken = async (to, path) => {
    await tick();
    const mail = mails.filter((m) => m.to === to).at(-1);
    const match = mail && new RegExp(`${path.replace(/\//g, '\\/')}\\?token=([A-Za-z0-9_-]+)`).exec(mail.text);
    return match ? match[1] : null;
  };
  const signIn = async (email, next) => {
    await call('POST', '/auth/request', { body: next ? { email, next } : { email } });
    const res = await call('GET', `/auth/confirm?token=${await lastToken(email, '/auth/confirm')}`);
    assert.strictEqual(res.status, 200, res.text);
    return res.json;
  };
  try {
    await run({ anna, jan, store, mails, lines, call, lastToken, signIn, tick, advance: (ms) => { now += ms; } });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('sign-in by link, /account, logout', async () => {
  await withService(async ({ anna, mails, call, signIn }) => {
    const { token, redirectTo } = await signIn(anna.email, '/invoices/7?tab=pdf');
    assert.strictEqual(redirectTo, '/invoices/7?tab=pdf');
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.strictEqual(mails[0].subject, 'Your sign-in link');
    assert.ok(mails[0].text.includes(`${APP_URL}/auth/confirm?token=`));
    assert.deepStrictEqual((await call('GET', '/account', { token })).json, anna);
    assert.strictEqual((await call('POST', '/auth/logout', { token })).status, 204);
    assert.strictEqual((await call('GET', '/account', { token })).status, 401);
    assert.strictEqual((await call('POST', '/auth/logout', { token })).status, 401);
  });
});

test('addresses are matched without regard to case and surrounding spaces', async () => {
  await withService(async ({ anna, call, lastToken }) => {
    assert.strictEqual((await call('POST', '/auth/request', { body: { email: ' Anna.Kowalska@EXAMPLE.pl ' } })).status, 202);
    assert.ok(await lastToken(anna.email, '/auth/confirm'));
  });
  assert.strictEqual(normalizeEmail(' Jan@Example.PL '), 'jan@example.pl');
  for (const bad of ['', 'jan', 'jan@', '@example.pl', 'jan@example', 'a b@example.pl', 'jan@example.pl\r\nBcc: x@y.z', 'jan@@example.pl', `${'a'.repeat(250)}@example.pl`, 42, null]) {
    assert.strictEqual(normalizeEmail(bad), null, JSON.stringify(bad));
  }
});

test('known and unknown addresses get the same answer, and unknown ones get no mail', async () => {
  await withService(async ({ anna, mails, call, tick }) => {
    const known = await call('POST', '/auth/request', { body: { email: anna.email } });
    const unknown = await call('POST', '/auth/request', { body: { email: 'ghost@example.pl' } });
    assert.deepStrictEqual(unknown, known);
    await tick();
    assert.deepStrictEqual(mails.map((m) => m.to), [anna.email]);
  });
});

test('the answer does not wait for the mailer, and a failing mailer is logged', async () => {
  let release;
  const slow = { send: () => new Promise((resolve, reject) => { release = reject; }) };
  await withService(async ({ anna, lines, call, tick }) => {
    const started = Date.now();
    assert.strictEqual((await call('POST', '/auth/request', { body: { email: anna.email } })).status, 202);
    assert.ok(Date.now() - started < 1000);
    release(new Error('provider down'));
    await tick();
    assert.ok(lines.some((line) => /failed/.test(line)));
  }, { mailer: slow });
});

test('links work once and expire after 15 minutes', async () => {
  await withService(async ({ anna, call, lastToken, advance }) => {
    await call('POST', '/auth/request', { body: { email: anna.email } });
    const once = await lastToken(anna.email, '/auth/confirm');
    assert.strictEqual((await call('GET', `/auth/confirm?token=${once}`)).status, 200);
    assert.strictEqual((await call('GET', `/auth/confirm?token=${once}`)).status, 400);
    await call('POST', '/auth/request', { body: { email: anna.email } });
    const late = await lastToken(anna.email, '/auth/confirm');
    advance(15 * 60 * 1000);
    assert.strictEqual((await call('GET', `/auth/confirm?token=${late}`)).status, 400);
  });
});

test('sign-in mail is throttled per address', async () => {
  await withService(async ({ anna, mails, call, tick }) => {
    for (let i = 0; i < 10; i += 1) assert.strictEqual((await call('POST', '/auth/request', { body: { email: anna.email } })).status, 202);
    await tick();
    assert.strictEqual(mails.length, 5);
  });
});

test('address change: confirmation by the new address only, old links die, sessions follow', async () => {
  await withService(async ({ anna, jan, call, lastToken, signIn }) => {
    const { token: session } = await signIn(jan.email);
    assert.strictEqual((await call('POST', '/account/email', { token: session, body: { email: anna.email } })).status, 409);
    assert.strictEqual((await call('POST', '/account/email', { token: session, body: { email: 'jan@x' } })).status, 400);
    assert.strictEqual((await call('POST', '/account/email', { body: { email: 'jan.nowy@example.pl' } })).status, 401);
    await call('POST', '/auth/request', { body: { email: jan.email } });
    const oldLink = await lastToken(jan.email, '/auth/confirm');
    assert.strictEqual((await call('POST', '/account/email', { token: session, body: { email: 'Jan.Nowy@example.pl' } })).status, 202);
    const change = await lastToken('jan.nowy@example.pl', '/account/email/confirm');
    assert.strictEqual((await call('GET', `/account/email/confirm?token=${oldLink}`)).status, 400, 'a sign-in token cannot confirm a change');
    assert.strictEqual((await call('GET', '/account', { token: session })).json.email, jan.email);
    assert.deepStrictEqual((await call('GET', `/account/email/confirm?token=${change}`)).json, { email: 'jan.nowy@example.pl' });
    assert.strictEqual((await call('GET', '/account', { token: session })).json.email, 'jan.nowy@example.pl');
    assert.strictEqual((await call('GET', `/auth/confirm?token=${oldLink}`)).status, 400, 'links to the old address die');
    assert.strictEqual((await call('GET', `/account/email/confirm?token=${change}`)).status, 400);
  });
});

test('only the latest pending change can complete', async () => {
  await withService(async ({ jan, call, lastToken, signIn }) => {
    const { token: session } = await signIn(jan.email);
    await call('POST', '/account/email', { token: session, body: { email: 'first@example.pl' } });
    const first = await lastToken('first@example.pl', '/account/email/confirm');
    await call('POST', '/account/email', { token: session, body: { email: 'second@example.pl' } });
    assert.strictEqual((await call('GET', `/account/email/confirm?token=${first}`)).status, 400);
  });
});

test('odd and oversized bodies are client errors; logs carry no tokens', async () => {
  await withService(async ({ anna, lines, call, signIn }) => {
    for (const raw of ['null', '[]', '42', '{', '{"email":42}', '{"email":["a@b.pl"]}']) {
      assert.strictEqual((await call('POST', '/auth/request', { raw })).status, 400, raw);
    }
    assert.strictEqual((await call('POST', '/auth/request', { raw: JSON.stringify({ email: anna.email, next: 'x'.repeat(5000) }) })).status, 413);
    const { token } = await signIn(anna.email);
    await call('GET', '/account', { token });
    assert.ok(lines.length > 0);
    assert.ok(lines.every((line) => !line.includes(token) && !line.includes('token=')), lines.join('\n'));
  });
});

test('next keeps local paths and replaces everything else with /', () => {
  for (const local of ['/invoices/7?tab=pdf', '/settings#billing', '/a/b%2Fc']) assert.strictEqual(safeRedirect(local), local);
  for (const hostile of ['https://evil.example', '//evil.example', '/\\evil.example', '\\/evil.example', 'http:evil.example', 'javascript:alert(1)',
    ' //evil.example', '\t/evil', '/\t/evil.example', '/\n/evil.example', '\u0000//evil.example', '', 'dashboard', null, 42]) {
    assert.strictEqual(safeRedirect(hostile), '/', JSON.stringify(hostile));
  }
});

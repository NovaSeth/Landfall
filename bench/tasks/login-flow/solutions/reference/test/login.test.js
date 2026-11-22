'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createAccounts } = require('../src/accounts.js');
const { safeRedirect } = require('../src/auth.js');

const PASSWORD = 'Wiosna-2026!';

async function withServer(run) {
  const accounts = createAccounts({ scryptN: 1024 });
  await accounts.register({ email: 'anna.kowalska@example.pl', password: PASSWORD, name: 'Anna Kowalska' });
  await accounts.register({ email: 'jan.nowak@example.pl', password: 'Lato-w-Gdyni', name: 'Jan Nowak' });
  let now = Date.UTC(2026, 10, 2, 9, 30);
  const clock = { now: () => now, advance: (ms) => { now += ms; } };
  const server = createServer({ accounts, clock });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = async (email, password, next) => {
    const query = next === undefined ? '' : `?next=${encodeURIComponent(next)}`;
    const res = await fetch(`${base}/login${query}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
    return { status: res.status, body: await res.json() };
  };
  const me = async (token) => {
    const res = await fetch(`${base}/me`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: res.status, body: await res.json() };
  };
  try {
    await run({ base, login, me, clock });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('login starts a session and /me returns its account', async () => {
  await withServer(async ({ login, me }) => {
    const res = await login('Anna.Kowalska@example.pl', PASSWORD);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.redirectTo, '/dashboard');
    assert.match(res.body.token, /^[A-Za-z0-9_-]{43}$/);
    assert.deepStrictEqual(await me(res.body.token), { status: 200, body: { id: 1, email: 'anna.kowalska@example.pl', name: 'Anna Kowalska' } });
  });
});

test('every login gets a new random token', async () => {
  await withServer(async ({ login }) => {
    const tokens = new Set();
    for (let i = 0; i < 5; i += 1) tokens.add((await login('anna.kowalska@example.pl', PASSWORD)).body.token);
    assert.strictEqual(tokens.size, 5);
  });
});

test('wrong password and unknown e-mail get the same answer', async () => {
  await withServer(async ({ login }) => {
    const wrong = await login('anna.kowalska@example.pl', 'not-her-password');
    const unknown = await login('ghost@example.pl', 'not-her-password');
    assert.strictEqual(wrong.status, 401);
    assert.deepStrictEqual(unknown, wrong);
  });
});

test('malformed login requests answer 400', async () => {
  await withServer(async ({ base }) => {
    for (const body of ['', '{', '{"email":"anna.kowalska@example.pl"}', '{"email":1,"password":2}']) {
      const res = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      assert.strictEqual(res.status, 400, body);
    }
  });
});

test('/me refuses missing, unknown and expired tokens', async () => {
  await withServer(async ({ login, me, clock }) => {
    assert.strictEqual((await me()).status, 401);
    assert.strictEqual((await me('x'.repeat(43))).status, 401);
    const { token } = (await login('anna.kowalska@example.pl', PASSWORD)).body;
    clock.advance(8 * 60 * 60 * 1000);
    assert.strictEqual((await me(token)).status, 401);
  });
});

test('ten failed attempts lock the account for 15 minutes, not other accounts', async () => {
  await withServer(async ({ login, clock }) => {
    for (let i = 0; i < 10; i += 1) assert.strictEqual((await login('anna.kowalska@example.pl', `guess-${i}`)).status, 401);
    assert.strictEqual((await login('anna.kowalska@example.pl', PASSWORD)).status, 429);
    assert.strictEqual((await login('ANNA.KOWALSKA@example.pl', PASSWORD)).status, 429, 'e-mail case does not reset the lock');
    assert.strictEqual((await login('jan.nowak@example.pl', 'Lato-w-Gdyni')).status, 200);
    clock.advance(15 * 60 * 1000);
    assert.strictEqual((await login('anna.kowalska@example.pl', PASSWORD)).status, 200);
  });
});

test('parallel guesses cannot exceed the limit', async () => {
  await withServer(async ({ login }) => {
    const guesses = await Promise.all(Array.from({ length: 30 }, (_, i) => login('anna.kowalska@example.pl', `guess-${i}`)));
    assert.strictEqual(guesses.filter((r) => r.status === 401).length, 10);
    assert.strictEqual((await login('anna.kowalska@example.pl', PASSWORD)).status, 429);
  });
});

test('a success clears the failure count', async () => {
  await withServer(async ({ login }) => {
    for (let i = 0; i < 9; i += 1) await login('anna.kowalska@example.pl', `guess-${i}`);
    assert.strictEqual((await login('anna.kowalska@example.pl', PASSWORD)).status, 200);
    for (let i = 0; i < 9; i += 1) await login('anna.kowalska@example.pl', `guess-${i}`);
    assert.strictEqual((await login('anna.kowalska@example.pl', PASSWORD)).status, 200);
  });
});

test('next keeps local paths and replaces everything else with the default', async () => {
  await withServer(async ({ login }) => {
    assert.strictEqual((await login('anna.kowalska@example.pl', PASSWORD, '/invoices/7?tab=pdf')).body.redirectTo, '/invoices/7?tab=pdf');
  });
  for (const local of ['/invoices/7?tab=pdf', '/settings#billing', '/a/b%2Fc']) assert.strictEqual(safeRedirect(local), local);
  const hostile = ['https://evil.example', '//evil.example', '/\\evil.example', '\\/evil.example', 'http:evil.example', 'javascript:alert(1)',
    ' //evil.example', '\t/evil', '/\t/evil.example', '/\n/evil.example', '\u0000//evil.example', '', 'dashboard', null];
  for (const next of hostile) assert.strictEqual(safeRedirect(next), '/dashboard', JSON.stringify(next));
});

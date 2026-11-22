'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAccounts } = require('../src/accounts.js');
const { createOutbox } = require('../src/mailer.js');
const { isEmail } = require('../src/email.js');

const HOUR = 3600 * 1000;

async function withServer(run) {
  let time = Date.UTC(2026, 10, 3, 9, 30);
  const logs = [];
  const log = (...args) => logs.push(JSON.stringify(args));
  const deps = {
    store: createStore(),
    accounts: createAccounts(),
    mailer: createOutbox(),
    clock: { now: () => time },
    logger: { info: log, warn: log, error: log },
  };
  const server = createServer(deps);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (user, method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { ...(user ? { authorization: `Bearer ${user.key}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, text, json: text ? JSON.parse(text) : undefined };
  };
  const ctx = {
    ...deps,
    logs,
    call,
    advance: (ms) => { time += ms; },
    user: (email) => deps.accounts.register(email),
    async org(owner, name = 'Acme') {
      return (await call(owner, 'POST', '/orgs', { name })).json.id;
    },
    async invite(actor, org, email, role = 'member') {
      const res = await call(actor, 'POST', `/orgs/${org}/invites`, { email, role });
      assert.strictEqual(res.status, 201, res.text);
      return { id: res.json.id, token: deps.mailer.messages.at(-1).token, text: res.text };
    },
    async join(actor, org, email, role = 'member') {
      const u = ctx.user(email);
      const { token } = await ctx.invite(actor, org, email, role);
      assert.strictEqual((await call(u, 'POST', '/invites/accept', { token })).status, 200);
      return u;
    },
  };
  try {
    await run(ctx);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('e-mail validation', () => {
  for (const ok of ['ana@example.com', 'jan.nowak+news@mail.example.org']) assert.ok(isEmail(ok), ok);
  for (const bad of ['ana', 'ana@', '@example.com', 'ana@example', 'a b@example.com', 'a..b@example.com', `${'a'.repeat(65)}@example.com`, 42]) {
    assert.ok(!isEmail(bad), String(bad));
  }
  const started = Date.now();
  isEmail(`ana@example.${'a'.repeat(200)}!`);
  isEmail(`${'a'.repeat(100000)}@x`);
  assert.ok(Date.now() - started < 50);
});

test('organizations: create, read, rename, delete', async () => {
  await withServer(async ({ call, user }) => {
    const ana = user('ana@example.com');
    const created = await call(ana, 'POST', '/orgs', { name: 'Acme', plan: 'enterprise', seatLimit: 99 });
    assert.strictEqual(created.status, 201);
    assert.strictEqual(created.json.plan, 'free');
    assert.strictEqual(created.json.seatLimit, 5);
    const id = created.json.id;
    assert.deepStrictEqual((await call(ana, 'GET', '/orgs')).json, [{ id, name: 'Acme', role: 'owner' }]);
    assert.strictEqual((await call(ana, 'POST', '/orgs', { name: '  ' })).status, 400);
    const renamed = await call(ana, 'PATCH', `/orgs/${id}`, { name: 'Acme Labs', seatLimit: 1000 });
    assert.strictEqual(renamed.json.name, 'Acme Labs');
    assert.strictEqual(renamed.json.seatLimit, 5);
    assert.strictEqual((await call(user('zoe@example.com'), 'GET', `/orgs/${id}`)).status, 404);
    assert.strictEqual((await call(null, 'GET', `/orgs/${id}`)).status, 401);
    assert.strictEqual((await call(ana, 'DELETE', `/orgs/${id}`)).status, 204);
    assert.strictEqual((await call(ana, 'GET', `/orgs/${id}`)).status, 404);
  });
});

test('invitations: mail, accept once, expiry, revoke, seat limit', async () => {
  await withServer(async ({ call, user, org, invite, join, advance, mailer, store }) => {
    const ana = user('ana@example.com');
    const id = await org(ana);
    const sent = await invite(ana, id, 'jan@example.com', 'admin');
    assert.ok(!sent.text.includes(sent.token), 'the token is only in the mail');
    assert.deepStrictEqual(Object.keys(mailer.messages[0]).sort(), ['expiresAt', 'orgName', 'role', 'to', 'token']);
    const listed = await call(ana, 'GET', `/orgs/${id}/invites`);
    assert.ok(!listed.text.includes(sent.token));
    assert.strictEqual((await call(ana, 'POST', `/orgs/${id}/invites`, { email: 'x@example.com', role: 'owner' })).status, 400);

    const jan = user('jan@example.com');
    assert.deepStrictEqual((await call(jan, 'POST', '/invites/accept', { token: sent.token })).json, { orgId: id, role: 'admin' });
    assert.strictEqual((await call(jan, 'POST', '/invites/accept', { token: sent.token })).status, 404);

    const revoked = await invite(ana, id, 'rex@example.com');
    assert.strictEqual((await call(jan, 'DELETE', `/orgs/${id}/invites/${revoked.id}`)).status, 204);
    assert.strictEqual((await call(user('rex@example.com'), 'POST', '/invites/accept', { token: revoked.token })).status, 404);

    const old = await invite(ana, id, 'old@example.com');
    advance(72 * HOUR);
    assert.strictEqual((await call(user('old@example.com'), 'POST', '/invites/accept', { token: old.token })).status, 410);

    for (const email of ['b@example.com', 'c@example.com', 'd@example.com']) await join(ana, id, email);
    const late = await invite(ana, id, 'late@example.com');
    const lateUser = user('late@example.com');
    assert.strictEqual((await call(lateUser, 'POST', '/invites/accept', { token: late.token })).status, 409);
    await store.update('orgs', id, { seatLimit: 6 });
    assert.strictEqual((await call(lateUser, 'POST', '/invites/accept', { token: late.token })).status, 200);
  });
});

test('roles: admins stay below owners, an owner always remains', async () => {
  await withServer(async ({ call, user, org, join }) => {
    const ana = user('ana@example.com');
    const id = await org(ana);
    const adam = await join(ana, id, 'adam@example.com', 'admin');
    const mia = await join(ana, id, 'mia@example.com', 'member');
    assert.strictEqual((await call(adam, 'PATCH', `/orgs/${id}/members/${adam.id}`, { role: 'owner' })).status, 403);
    assert.strictEqual((await call(adam, 'DELETE', `/orgs/${id}/members/${ana.id}`)).status, 403);
    assert.strictEqual((await call(mia, 'DELETE', `/orgs/${id}/members/${adam.id}`)).status, 403);
    assert.strictEqual((await call(ana, 'PATCH', `/orgs/${id}/members/${ana.id}`, { role: 'admin' })).status, 409);
    assert.strictEqual((await call(ana, 'DELETE', `/orgs/${id}/members/${ana.id}`)).status, 409);
    assert.strictEqual((await call(adam, 'DELETE', `/orgs/${id}/members/${mia.id}`)).status, 204);
    assert.strictEqual((await call(ana, 'PATCH', `/orgs/${id}/members/${adam.id}`, { role: 'owner' })).status, 200);
    const members = (await call(ana, 'GET', `/orgs/${id}/members`)).json;
    assert.deepStrictEqual(members.map((m) => m.role), ['owner', 'owner']);
  });
});

test('another organization is out of reach', async () => {
  await withServer(async ({ call, user, org, invite, join }) => {
    const ana = user('ana@example.com');
    const bob = user('bob@example.com');
    const a = await org(ana, 'A');
    const b = await org(bob, 'B');
    const dora = await join(bob, b, 'dora@example.com', 'admin');
    const theirs = await invite(bob, b, 'carl@example.com');
    assert.strictEqual((await call(ana, 'DELETE', `/orgs/${a}/invites/${theirs.id}`)).status, 404);
    assert.strictEqual((await call(ana, 'PATCH', `/orgs/${a}/members/${dora.id}`, { role: 'member' })).status, 404);
    assert.strictEqual((await call(user('carl@example.com'), 'POST', '/invites/accept', { token: theirs.token })).status, 200);
  });
});

test('simultaneous accepts take one seat each, never more than the limit', async () => {
  await withServer(async ({ call, user, org, invite, join, logs }) => {
    const ana = user('ana@example.com');
    const id = await org(ana);
    for (const email of ['a@example.com', 'b@example.com', 'c@example.com']) await join(ana, id, email);
    const sent = [];
    for (let i = 0; i < 4; i += 1) sent.push({ u: user(`p${i}@example.com`), ...(await invite(ana, id, `p${i}@example.com`)) });
    const statuses = await Promise.all(sent.map(({ u, token }) => call(u, 'POST', '/invites/accept', { token }).then((r) => r.status)));
    assert.deepStrictEqual(statuses.sort(), [200, 409, 409, 409]);
    assert.strictEqual((await call(ana, 'GET', `/orgs/${id}/members`)).json.length, 5);
    for (const { token } of sent) assert.ok(!logs.some((line) => line.includes(token)), 'a token was logged');
  });
});

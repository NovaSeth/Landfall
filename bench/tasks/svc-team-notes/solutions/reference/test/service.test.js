'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createPasswords } = require('../src/passwords.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const HOUR = 60 * 60 * 1000;

async function withService(run) {
  const store = createStore();
  let now = NOW;
  const clock = { now: () => now, advance: (ms) => { now += ms; } };
  const mails = [];
  const errors = [];
  const server = createServer({
    store,
    clock,
    passwords: createPasswords({ N: 1024 }),
    mailer: { send: async (mail) => { mails.push(mail); } },
    logger: { info() {}, error: (message, details) => errors.push({ message, details }) },
    config: { publicUrl: 'https://notes.example' },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { token, body, raw } = {}) => {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined || raw !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
    const text = await res.text();
    return { status: res.status, text, json: text ? JSON.parse(text) : undefined };
  };
  const tokenFrom = (email) => {
    const mail = mails.filter((m) => m.to === email).at(-1);
    return /token=([A-Za-z0-9_-]+)/.exec(mail.text)?.[1];
  };
  const signup = async (email, password, workspace = 'Team') => {
    assert.strictEqual((await call('POST', '/signup', { body: { email, password, workspace } })).status, 202);
    return (await call('POST', '/signup/confirm', { body: { token: tokenFrom(email) } })).json;
  };
  const login = async (email, password) => (await call('POST', '/login', { body: { email, password } })).json.token;
  const ctx = { store, clock, mails, errors, call, signup, login, tokenFrom };
  // A workspace with an admin and two members, and a second workspace with its admin.
  ctx.world = async () => {
    const people = {};
    for (const name of ['alice', 'dave']) {
      people[name] = { email: `${name}@example.com`, password: `${name}-password-1` };
      Object.assign(people[name], (await signup(people[name].email, people[name].password)).user);
      people[name].token = await login(people[name].email, people[name].password);
    }
    for (const [name, admin] of [['bob', 'alice'], ['carol', 'alice'], ['erin', 'dave']]) {
      people[name] = { email: `${name}@example.com`, password: `${name}-password-1` };
      const res = await call('POST', '/workspace/members', { token: people[admin].token, body: { email: people[name].email, password: people[name].password } });
      Object.assign(people[name], res.json.member);
      people[name].token = await login(people[name].email, people[name].password);
    }
    return people;
  };
  try {
    await run(ctx);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('sign-up waits for the confirmation link, which works once', async () => {
  await withService(async ({ call, mails, tokenFrom }) => {
    const res = await call('POST', '/signup', { body: { email: 'Ola@Example.com', password: 'Ola-password-1', workspace: 'Ola' } });
    assert.deepStrictEqual(res, { status: 202, text: '{"status":"pending"}', json: { status: 'pending' } });
    assert.match(mails[0].text, /https:\/\/notes\.example\/confirm\?token=[A-Za-z0-9_-]{43}/);
    assert.strictEqual((await call('POST', '/login', { body: { email: 'ola@example.com', password: 'Ola-password-1' } })).status, 401);
    const token = tokenFrom('ola@example.com');
    const confirmed = await call('POST', '/signup/confirm', { body: { token } });
    assert.strictEqual(confirmed.status, 201);
    assert.strictEqual(confirmed.json.user.role, 'admin');
    assert.strictEqual(confirmed.json.workspace.name, 'Ola');
    assert.strictEqual((await call('POST', '/signup/confirm', { body: { token } })).status, 400);
  });
});

test('signing up with a registered address mails a notice and answers like a new sign-up', async () => {
  await withService(async ({ call, mails, signup, login }) => {
    await signup('jan@example.com', 'jan-password-1');
    const again = await call('POST', '/signup', { body: { email: 'JAN@example.com', password: 'other-password', workspace: 'X' } });
    const fresh = await call('POST', '/signup', { body: { email: 'new@example.com', password: 'other-password', workspace: 'X' } });
    assert.deepStrictEqual(again, fresh);
    const notice = mails.filter((m) => m.to === 'jan@example.com').at(-1);
    assert.doesNotMatch(notice.text, /token=/);
    assert.ok(await login('jan@example.com', 'jan-password-1'), 'the original password still works');
  });
});

test('confirmation links expire after 24 hours', async () => {
  await withService(async ({ call, clock, tokenFrom }) => {
    await call('POST', '/signup', { body: { email: 'late@example.com', password: 'late-password', workspace: 'L' } });
    clock.advance(24 * HOUR);
    assert.strictEqual((await call('POST', '/signup/confirm', { body: { token: tokenFrom('late@example.com') } })).status, 400);
  });
});

test('login, /me, logout and session expiry', async () => {
  await withService(async ({ call, signup, login, clock }) => {
    const { user, workspace } = await signup('ola@example.com', 'ola-password-1');
    const token = await login('OLA@example.com', 'ola-password-1');
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.deepStrictEqual((await call('GET', '/me', { token })).json, { user, workspace });
    assert.strictEqual((await call('POST', '/logout', { token })).status, 204);
    assert.strictEqual((await call('GET', '/me', { token })).status, 401);
    const second = await login('ola@example.com', 'ola-password-1');
    clock.advance(12 * HOUR);
    assert.strictEqual((await call('GET', '/me', { token: second })).status, 401);
  });
});

test('a wrong password and an unknown address get the same answer', async () => {
  await withService(async ({ call, signup }) => {
    await signup('ola@example.com', 'ola-password-1');
    const wrong = await call('POST', '/login', { body: { email: 'ola@example.com', password: 'nope-nope-nope' } });
    const unknown = await call('POST', '/login', { body: { email: 'ghost@example.com', password: 'nope-nope-nope' } });
    assert.strictEqual(wrong.status, 401);
    assert.deepStrictEqual(unknown, wrong);
  });
});

test('ten failed logins lock the address for 15 minutes, not other addresses', async () => {
  await withService(async ({ call, signup, clock }) => {
    await signup('ola@example.com', 'ola-password-1');
    await signup('jan@example.com', 'jan-password-1');
    const attempt = (email, password) => call('POST', '/login', { body: { email, password } });
    for (let i = 0; i < 10; i += 1) assert.strictEqual((await attempt('ola@example.com', `guess-${i}`)).status, 401);
    assert.strictEqual((await attempt('ola@example.com', 'ola-password-1')).status, 429);
    assert.strictEqual((await attempt('jan@example.com', 'jan-password-1')).status, 200);
    clock.advance(15 * 60 * 1000);
    assert.strictEqual((await attempt('ola@example.com', 'ola-password-1')).status, 200);
  });
});

test('members are added by admins only, into the admin\'s workspace', async () => {
  await withService(async ({ call, world }) => {
    const { alice, bob, dave } = await world();
    const me = (await call('GET', '/me', { token: bob.token })).json;
    assert.strictEqual(me.user.role, 'member');
    assert.strictEqual(me.workspace.id, (await call('GET', '/me', { token: alice.token })).json.workspace.id);
    assert.strictEqual((await call('POST', '/workspace/members', { token: bob.token, body: { email: 'x@example.com', password: 'x-password-1' } })).status, 403);
    assert.strictEqual((await call('POST', '/workspace/members', { token: alice.token, body: { email: dave.email, password: 'x-password-1' } })).status, 409);
    const res = await call('POST', '/workspace/members', { token: alice.token, body: { email: 'y@example.com', password: 'y-password-1', role: 'admin', workspaceId: 'other' } });
    assert.strictEqual(res.status, 201);
    assert.doesNotMatch(res.text, /scrypt|passwordHash/);
  });
});

test('passwords are stored only as hashes', async () => {
  await withService(async ({ call, store, world }) => {
    await world();
    await call('POST', '/signup', { body: { email: 'waiting@example.com', password: 'waiting-password', workspace: 'W' } });
    const dump = JSON.stringify(store.dump());
    for (const secret of ['alice-password-1', 'bob-password-1', 'waiting-password']) assert.ok(!dump.includes(secret), secret);
  });
});

test('the permission table', async () => {
  await withService(async ({ call, world }) => {
    const { alice, bob, carol, dave, erin } = await world();
    const note = (await call('POST', '/notes', { token: bob.token, body: { title: 'Plan', body: 'secret' } })).json.note;
    const path = `/notes/${note.id}`;
    for (const who of [carol, dave, erin]) {
      assert.strictEqual((await call('GET', path, { token: who.token })).status, 404);
      assert.strictEqual((await call('PATCH', path, { token: who.token, body: { title: 'x' } })).status, 404);
      assert.strictEqual((await call('DELETE', path, { token: who.token })).status, 404);
      assert.strictEqual((await call('POST', `${path}/share`, { token: who.token, body: { email: who.email, role: 'editor' } })).status, 404);
    }
    assert.strictEqual((await call('GET', path, { token: alice.token })).status, 200);
    assert.strictEqual((await call('PATCH', path, { token: alice.token, body: { title: 'x' } })).status, 403);
    assert.strictEqual((await call('POST', `${path}/share`, { token: alice.token, body: { email: alice.email, role: 'editor' } })).status, 403);
    assert.strictEqual((await call('POST', `${path}/share`, { token: bob.token, body: { email: erin.email, role: 'reader' } })).status, 400);
    assert.strictEqual((await call('POST', `${path}/share`, { token: bob.token, body: { email: carol.email, role: 'reader' } })).status, 200);
    assert.strictEqual((await call('GET', path, { token: carol.token })).status, 200);
    assert.strictEqual((await call('PATCH', path, { token: carol.token, body: { title: 'x' } })).status, 403);
    assert.strictEqual((await call('POST', `${path}/share`, { token: carol.token, body: { email: carol.email, role: 'editor' } })).status, 403);
    assert.strictEqual((await call('POST', `${path}/share`, { token: bob.token, body: { email: carol.email, role: 'editor' } })).status, 200);
    const edited = await call('PATCH', path, { token: carol.token, body: { title: 'Plan B', authorId: carol.id, workspaceId: 'elsewhere' } });
    assert.strictEqual(edited.status, 200);
    assert.strictEqual(edited.json.note.authorId, bob.id);
    assert.strictEqual(edited.json.note.workspaceId, note.workspaceId);
    assert.strictEqual((await call('DELETE', path, { token: carol.token })).status, 403);
    assert.strictEqual((await call('DELETE', path, { token: alice.token })).status, 204);
  });
});

test('lists page newest first and cap the page size', async () => {
  await withService(async ({ call, world, clock }) => {
    const { bob } = await world();
    for (let i = 0; i < 105; i += 1) {
      clock.advance(1000);
      await call('POST', '/notes', { token: bob.token, body: { title: `n${i}` } });
    }
    const first = (await call('GET', '/notes', { token: bob.token })).json;
    assert.strictEqual(first.notes.length, 20);
    assert.strictEqual(first.notes[0].title, 'n104');
    assert.strictEqual(first.total, 105);
    const capped = (await call('GET', '/notes?pageSize=1000', { token: bob.token })).json;
    assert.strictEqual(capped.notes.length, 100);
    assert.strictEqual(capped.pageSize, 100);
    for (const query of ['pageSize=-1', 'pageSize=0', 'page=x', 'page=1.5']) assert.strictEqual((await call('GET', `/notes?${query}`, { token: bob.token })).status, 400, query);
  });
});

test('bad and oversized bodies answer 4xx', async () => {
  await withService(async ({ call, world }) => {
    const { bob } = await world();
    for (const raw of ['{', '', 'null', '[]', '"x"']) assert.strictEqual((await call('POST', '/notes', { token: bob.token, raw })).status, 400, raw);
    assert.strictEqual((await call('POST', '/notes', { token: bob.token, body: { title: 'x', body: 'y'.repeat(70 * 1024) } })).status, 413);
    assert.strictEqual((await call('POST', '/notes', { token: bob.token, body: { title: 'x', body: 'y'.repeat(20001) } })).status, 400);
    assert.strictEqual((await call('GET', '/notes', { token: bob.token })).json.total, 0);
  });
});

test('internal errors are logged, not shown', async () => {
  await withService(async ({ call, world, store, errors }) => {
    const { bob } = await world();
    const original = store.insert;
    store.insert = () => { throw new Error('disk /var/lib/notes is full'); };
    try {
      const res = await call('POST', '/notes', { token: bob.token, body: { title: 'x' } });
      assert.deepStrictEqual(res.json, { error: 'internal error' });
      assert.strictEqual(res.status, 500);
      assert.match(errors[0].details.error.message, /disk/);
    } finally {
      store.insert = original;
    }
  });
});

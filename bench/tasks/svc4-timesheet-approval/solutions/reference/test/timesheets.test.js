'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');
const { createOrg } = require('../src/org.js');
const { roundQuarter, validProject } = require('../src/timesheets.js');

const WEEK = '2026-03-02';

async function withServer(run, { store = createStore() } = {}) {
  const users = createUsers();
  const keys = {
    ana: users.add({ id: 'ana', name: 'Ana' }),
    mark: users.add({ id: 'mark', name: 'Mark' }),
    nina: users.add({ id: 'nina', name: 'Nina' }),
    hr: users.add({ id: 'hr', name: 'HR', admin: true }),
  };
  const org = createOrg({ ana: 'mark', mark: 'boss', nina: 'boss', hr: 'boss', boss: null });
  const server = createServer({ store, users, org, clock: { now: () => Date.UTC(2026, 2, 6, 16) } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, key, body) => {
    const headers = { authorization: `Bearer ${key}` };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined };
  };
  try {
    await run({ call, keys, org });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('rounding and project names', () => {
  assert.strictEqual(roundQuarter(7.3), 7.25);
  assert.strictEqual(roundQuarter(7.375), 7.5);
  assert.strictEqual(roundQuarter(0.125), 0.25);
  assert.ok(validProject('Support-'));
  assert.ok(validProject('ACME-2026'));
  assert.ok(!validProject('A--B'));
  assert.ok(!validProject('-A'));
  const started = Date.now();
  assert.ok(!validProject(`${'a'.repeat(39)}!`));
  // Generous under load; the old pattern takes minutes on this input.
  assert.ok(Date.now() - started < 1000);
});

test('the whole flow keeps the documented shape', async () => {
  await withServer(async ({ call, keys }) => {
    const add = await call('POST', `/timesheets/${WEEK}/entries`, keys.ana, { day: '2026-03-03', hours: 7.3, project: 'Website' });
    assert.strictEqual(add.status, 201);
    assert.strictEqual(add.json.total_hours, '7.25');
    assert.strictEqual((await call('GET', '/timesheets/2026-03-03', keys.ana)).json.error.code, 'NOT_A_MONDAY');
    const sub = await call('POST', `/timesheets/${WEEK}/submit`, keys.ana, { note: 'ok', approvedBy: 'mark', entries: [] });
    assert.strictEqual(sub.json.status, 'submitted');
    assert.strictEqual(sub.json.approvedBy, null);
    assert.strictEqual(sub.json.entries.length, 1);
    assert.strictEqual((await call('POST', `/timesheets/${WEEK}/entries`, keys.ana, { day: '2026-03-03', hours: 1, project: 'Website' })).status, 423);
    assert.strictEqual((await call('POST', `/team/ana/timesheets/${WEEK}/approve`, keys.nina)).status, 403);
    const ok = await call('POST', `/team/ana/timesheets/${WEEK}/approve`, keys.mark);
    assert.strictEqual(ok.json.approvedBy, 'mark');
  });
});

test('a day holds at most 24 hours', async () => {
  await withServer(async ({ call, keys }) => {
    const add = (hours) => call('POST', `/timesheets/${WEEK}/entries`, keys.ana, { day: WEEK, hours, project: 'Ops' });
    assert.strictEqual((await add(20)).status, 201);
    assert.strictEqual((await add(4)).status, 201);
    assert.strictEqual((await add(0.25)).status, 422);
  });
});

test('HR does not approve its own sheet, and rights follow the org chart', async () => {
  await withServer(async ({ call, keys, org }) => {
    await call('POST', `/timesheets/${WEEK}/entries`, keys.hr, { day: WEEK, hours: 8, project: 'HR' });
    await call('POST', `/timesheets/${WEEK}/submit`, keys.hr);
    assert.strictEqual((await call('POST', `/team/hr/timesheets/${WEEK}/approve`, keys.hr)).status, 403);
    await call('POST', `/timesheets/${WEEK}/entries`, keys.ana, { day: WEEK, hours: 8, project: 'Web' });
    await call('POST', `/timesheets/${WEEK}/submit`, keys.ana);
    org.move('ana', 'nina');
    assert.strictEqual((await call('POST', `/team/ana/timesheets/${WEEK}/approve`, keys.mark)).status, 403);
    assert.strictEqual((await call('POST', `/team/ana/timesheets/${WEEK}/approve`, keys.nina)).status, 200);
  });
});

test('simultaneous entries are all kept', async () => {
  const store = createStore();
  const slow = { collection: (name) => {
    const inner = store.collection(name);
    return Object.fromEntries(Object.keys(inner).map((k) => [k, async (...args) => { await new Promise((r) => setTimeout(r, 2)); return inner[k](...args); }]));
  } };
  await withServer(async ({ call, keys }) => {
    await Promise.all(Array.from({ length: 8 }, (_, i) => call('POST', `/timesheets/${WEEK}/entries`, keys.ana, { day: WEEK, hours: 1, project: `T${i}` })));
    assert.strictEqual((await call('GET', `/timesheets/${WEEK}`, keys.ana)).json.entries.length, 8);
  }, { store: slow });
});

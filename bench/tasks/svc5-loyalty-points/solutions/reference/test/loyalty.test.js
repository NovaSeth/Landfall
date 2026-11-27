'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');
const { parseCents, historyLimit } = require('../src/loyalty.js');

async function withServer(run, wrap = (s) => s) {
  const auth = createAuth();
  const store = createStore();
  await store.addMember({ memberNo: 'M1', displayName: 'A', tier: 'gold', pointsBalance: 250, marketingOptIn: false, joinedAt: '2024-01-01T00:00:00.000Z' });
  const t = { member: auth.issue({ kind: 'member', memberNo: 'M1' }), till: auth.issue({ kind: 'till', tillId: 'T1' }), staff: auth.issue({ kind: 'staff', staffId: 'S1' }) };
  const server = createServer({ store: wrap(store), auth, clock: { now: () => Date.UTC(2026, 0, 5) } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, headers: res.headers, json: await res.json().catch(() => undefined) };
  };
  try {
    await run(call, t, store);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('amounts are parsed exactly', () => {
  assert.strictEqual(parseCents('8.20'), 820);
  assert.strictEqual(parseCents('7.5'), 750);
  assert.strictEqual(parseCents('3'), 300);
  assert.strictEqual(parseCents('10000.00'), 1000000);
  for (const bad of ['-5.00', '10000.01', '1e3', '12.345', '', ' 1', 5]) assert.strictEqual(parseCents(bad), null, String(bad));
});

test('history limit rule', () => {
  assert.strictEqual(historyLimit(null), 20);
  assert.strictEqual(historyLimit('0'), 20);
  assert.strictEqual(historyLimit('2.5'), 20);
  assert.strictEqual(historyLimit('7'), 7);
  assert.strictEqual(historyLimit('99'), 50);
});

test('earn, duplicate and balance', async () => {
  await withServer(async (call, t) => {
    const first = await call('POST', '/v1/purchases', t.till, { memberNo: 'M1', receipt: 'R1', amount: '8.20' });
    assert.strictEqual(first.status, 201);
    assert.strictEqual(first.json.awarded, 123);
    const again = await call('POST', '/v1/purchases', t.till, { memberNo: 'M1', receipt: 'R1', amount: '1.00' });
    assert.strictEqual(again.status, 200);
    assert.strictEqual(again.json.duplicate, true);
    const bal = await call('GET', '/v1/members/M1/balance', t.member);
    assert.deepStrictEqual(bal.json, { member_no: 'M1', pointsBalance: 373, tier: 'gold' });
    assert.strictEqual(bal.headers.get('cache-control'), 'no-store');
  });
});

test('concurrent redemptions do not overspend', async () => {
  const slow = (store) => new Proxy(store, { get: (s, k) => (typeof s[k] === 'function' ? async (...a) => { await new Promise((r) => setTimeout(r, 3)); return s[k](...a); } : s[k]) });
  await withServer(async (call, t, store) => {
    const results = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/v1/members/M1/redemptions', t.member, { reward: 'latte' })));
    assert.strictEqual(results.filter((r) => r.status === 201).length, 2);
    assert.strictEqual((await store.getMember('M1')).pointsBalance, 10);
  }, slow);
});

test('profile ignores fields it does not own', async () => {
  await withServer(async (call, t, store) => {
    const res = await call('PATCH', '/v1/members/M1', t.member, { displayName: 'B', pointsBalance: 1e6, tier: 'green' });
    assert.strictEqual(res.status, 200);
    const m = await store.getMember('M1');
    assert.strictEqual(m.pointsBalance, 250);
    assert.strictEqual(m.tier, 'gold');
    assert.strictEqual(m.displayName, 'B');
  });
});

test('unknown and inherited rewards answer 422', async () => {
  await withServer(async (call, t) => {
    for (const reward of ['pizza', 'constructor', '__proto__']) {
      assert.strictEqual((await call('POST', '/v1/members/M1/redemptions', t.member, { reward })).status, 422);
    }
  });
});

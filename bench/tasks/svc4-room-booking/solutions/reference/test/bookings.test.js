'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');
const { parseTime, isDay, icsText } = require('../src/bookings.js');

const NOW = Date.UTC(2026, 2, 2, 8, 0);
const ROOMS = [{ id: 'r1', name: 'Fjord' }, { id: 'r2', name: 'Glacier' }, { id: 'r10', name: 'Summit' }];

async function withServer(run, { store = createStore() } = {}) {
  const users = createUsers();
  const anna = users.add({ id: 'anna', name: 'Anna' });
  const jan = users.add({ id: 'jan', name: 'Jan' });
  const admin = users.add({ id: 'olga', name: 'Olga', admin: true });
  const server = createServer({ store, users, rooms: ROOMS, clock: { now: () => NOW } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { key, body } = {}) => {
    const headers = {};
    if (key) headers.authorization = `Bearer ${key}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, text, json, headers: res.headers };
  };
  try {
    await run({ call, anna, jan, admin });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('times and days are validated in linear time', () => {
  assert.strictEqual(parseTime('2026-03-02T09:00'), Date.UTC(2026, 2, 2, 9) / 60000);
  for (const bad of ['2026-02-30T09:00', '2026-03-02T24:00', '2026-03-02T09:60', '2026-3-2T9:00', ['2026-03-02T09:00'], `${'1'.repeat(40)}x`]) {
    assert.strictEqual(parseTime(bad), null, String(bad));
  }
  assert.ok(isDay('2028-02-29'));
  assert.ok(!isDay('2026-02-29'));
  const started = Date.now();
  isDay(`${'2'.repeat(50000)}x`);
  assert.ok(Date.now() - started < 100);
});

test('feed text is escaped as RFC 5545 TEXT', () => {
  assert.strictEqual(icsText('Budget, Q3; a\\b'), 'Budget\\, Q3\\; a\\\\b');
  assert.strictEqual(icsText('a\r\nEND:VEVENT\nb\rc'), 'a\\nEND:VEVENT\\nb\\nc');
});

test('create, list in string order of rooms, round up, clash', async () => {
  await withServer(async ({ call, anna, jan }) => {
    for (const room of ['r2', 'r10', 'r1']) {
      assert.strictEqual((await call('POST', '/bookings', { key: anna, body: { room_id: room, start: '2026-03-02T09:00', minutes: 16, title: room } })).status, 201);
    }
    const day = await call('GET', '/bookings?date=2026-03-02', { key: jan });
    assert.deepStrictEqual(day.json.bookings.map((b) => b.room_id), ['r1', 'r10', 'r2']);
    assert.deepStrictEqual(day.json.bookings.map((b) => b.minutes), [30, 30, 30]);
    const clash = await call('POST', '/bookings', { key: jan, body: { room_id: 'r1', start: '2026-03-02T09:15', title: 'x' } });
    assert.strictEqual(clash.status, 409);
    assert.strictEqual(clash.json.error.code, 'SLOT_TAKEN');
    assert.strictEqual(clash.json.error.conflict, day.json.bookings[0].id);
    assert.strictEqual((await call('POST', '/bookings', { key: jan, body: { room_id: 'r3', start: '2026-03-02T09:00', title: 'x' } })).status, 422);
  });
});

test('the body cannot set bookedBy and types are strict', async () => {
  await withServer(async ({ call, anna, jan }) => {
    const made = await call('POST', '/bookings', { key: jan, body: { room_id: 'r1', start: '2026-03-02T10:00', title: 'x', bookedBy: 'anna' } });
    assert.strictEqual(made.json.bookedBy, 'jan');
    assert.strictEqual((await call('DELETE', `/bookings/${made.json.id}`, { key: anna })).status, 403);
    for (const body of [{ room_id: ['r1'], start: '2026-03-02T10:00', title: 'x' }, { room_id: 'r1', start: '2026-03-02T12:00', title: ['x'] }]) {
      assert.strictEqual((await call('POST', '/bookings', { key: anna, body })).status, 400);
    }
  });
});

test('private titles stay private, in the clash message too', async () => {
  await withServer(async ({ call, anna, jan, admin }) => {
    const made = await call('POST', '/bookings', { key: anna, body: { room_id: 'r2', start: '2026-03-02T10:00', title: 'Secret, really', private: true } });
    assert.strictEqual((await call('GET', `/bookings/${made.json.id}`, { key: admin })).json.title, 'Busy');
    const clash = await call('POST', '/bookings', { key: jan, body: { room_id: 'r2', start: '2026-03-02T10:00', title: 'x' } });
    assert.doesNotMatch(clash.text, /Secret/);
    const feed = await call('GET', '/rooms/r2/calendar.ics');
    assert.match(feed.text, /\r\nSUMMARY:Busy\r\n/);
  });
});

test('titles with line breaks stay on their SUMMARY line', async () => {
  await withServer(async ({ call, anna }) => {
    await call('POST', '/bookings', { key: anna, body: { room_id: 'r1', start: '2026-03-02T10:00', title: 'a\r\nATTENDEE:mailto:x@y' } });
    const feed = await call('GET', '/rooms/r1/calendar.ics');
    assert.doesNotMatch(feed.text, /\r\nATTENDEE/);
    assert.match(feed.text, /SUMMARY:a\\nATTENDEE:mailto:x@y\r\n/);
  });
});

test('simultaneous overlapping bookings leave one', async () => {
  const store = createStore();
  const slow = { collection: (name) => {
    const inner = store.collection(name);
    return Object.fromEntries(Object.keys(inner).map((k) => [k, async (...args) => { await new Promise((r) => setTimeout(r, 2)); return inner[k](...args); }]));
  } };
  await withServer(async ({ call, anna }) => {
    const results = await Promise.all(Array.from({ length: 10 }, () => call('POST', '/bookings', { key: anna, body: { room_id: 'r1', start: '2026-03-02T10:00', title: 'race' } })));
    assert.strictEqual(results.filter((r) => r.status === 201).length, 1);
  }, { store: slow });
});

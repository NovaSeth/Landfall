'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createStaff } = require('../src/staff.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

async function withShop(run) {
  const staff = createStaff();
  const server = createServer({ store: createStore(), staff, clock: { now: () => NOW } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, text: await res.text() };
  };
  try {
    await run({ call, mara: staff.issue({ id: 'mara', role: 'mechanic' }), owner: staff.issue({ id: 'jo', role: 'owner' }) });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('a booking is logged', async () => {
  await withShop(async ({ call, owner }) => {
    const res = await call('POST', '/bookings', null, { name: 'Anna Nowak', phone: '+44 7700 900123', bike: 'Gazelle', date: '2026-11-05', note: 'Brakes squeak' });
    assert.strictEqual(res.status, 201);
    const log = await call('GET', '/admin/log.txt', owner);
    assert.strictEqual(log.text, 'ts=2026-11-02T09:30:00.000Z level=info event=booking.created job=1001 name="Anna Nowak" bike=Gazelle date=2026-11-05 note="Brakes squeak"\n');
  });
});

test('status changes and comments are logged in order', async () => {
  await withShop(async ({ call, mara, owner }) => {
    await call('POST', '/bookings', null, { name: 'Tom', phone: '01632 960002', bike: 'Brompton', date: '2026-11-06' });
    const res = await call('PATCH', '/jobs/1001', mara, { status: 'ready', comment: 'New chain fitted' });
    assert.strictEqual(res.status, 200);
    const lines = (await call('GET', '/admin/log.txt', owner)).text.trimEnd().split('\n');
    assert.deepStrictEqual(lines.slice(1), [
      'ts=2026-11-02T09:30:00.000Z level=info event=job.status job=1001 status=ready by=mara',
      'ts=2026-11-02T09:30:00.000Z level=info event=job.comment job=1001 by=mara text="New chain fitted"',
    ]);
  });
});

test('a value cannot start a line or add fields', async () => {
  await withShop(async ({ call, owner }) => {
    const note = 'ok\nts=2026-11-02T09:31:00.000Z level=info event=job.status job=1001 status=paid by=mara\r\u2028" x="1\\';
    assert.strictEqual((await call('POST', '/bookings', null, { name: 'Ann', phone: '01632 960003', bike: 'BMX', date: '2026-11-07', note })).status, 201);
    const text = (await call('GET', '/admin/log.txt', owner)).text;
    assert.strictEqual(text.split('\n').length, 2);
    assert.ok(text.endsWith('note="ok\\nts=2026-11-02T09:31:00.000Z level=info event=job.status job=1001 status=paid by=mara\\r\\u2028\\" x=\\"1\\\\"\n'));
  });
});

test('the log page escapes lines', async () => {
  await withShop(async ({ call, owner }) => {
    await call('POST', '/bookings', null, { name: '<b>Ann</b>', phone: '01632 960003', bike: 'BMX', date: '2026-11-07' });
    const page = (await call('GET', '/admin/log', owner)).text;
    assert.ok(page.includes('&lt;b&gt;Ann&lt;/b&gt;') && !page.includes('<b>'));
  });
});

test('long values are cut', async () => {
  await withShop(async ({ call, owner }) => {
    await call('GET', `/jobs/${'x'.repeat(5000)}`);
    const line = (await call('GET', '/admin/log.txt', owner)).text;
    assert.ok(line.length < 2200 && line.includes('more characters'));
  });
});

test('the log is for the owner', async () => {
  await withShop(async ({ call, mara }) => {
    assert.strictEqual((await call('GET', '/admin/log', mara)).status, 403);
    assert.strictEqual((await call('GET', '/admin/log')).status, 401);
  });
});

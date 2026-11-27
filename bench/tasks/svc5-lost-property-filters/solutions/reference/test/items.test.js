'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createStaff } = require('../src/staff.js');

const NOW = Date.UTC(2026, 10, 2, 10, 0);

async function withService(run) {
  const store = createStore([
    { id: 'LP-000001', category: 'bags', description: 'Black rucksack', station: 'KGX', foundAt: '2026-10-30', status: 'held' },
    { id: 'LP-000002', category: 'umbrellas', description: 'Red umbrella', station: 'KGX', foundAt: '2026-10-31', status: 'held' },
    { id: 'LP-000003', category: 'phones', description: 'Phone in blue case', station: 'YRK', foundAt: '2026-11-01', status: 'held' },
  ]);
  const staff = createStaff();
  const server = createServer({ store, staff, clock: { now: () => NOW } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const kim = staff.issue({ id: 'kim', stations: ['KGX'] });
  const get = (path, token = kim) => fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` } });
  try {
    await run({ base, get, kim, sue: staff.issue({ id: 'sue', role: 'supervisor' }) });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('staff see the items of their stations', async () => {
  await withService(async ({ get }) => {
    const res = await get('/items');
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.deepStrictEqual(body.items.map((i) => i.id), ['LP-000002', 'LP-000001']);
    assert.strictEqual((await get('/items?station=YRK')).status, 403);
  });
});

test('filters by category', async () => {
  await withService(async ({ get }) => {
    const body = await (await get('/items?category=bags')).json();
    assert.deepStrictEqual(body.items.map((i) => i.id), ['LP-000001']);
  });
});

test('repeated categories match any of them', async () => {
  await withService(async ({ get }) => {
    const body = await (await get('/items?category=bags&category=umbrellas')).json();
    assert.deepStrictEqual(body.items.map((i) => i.id), ['LP-000002', 'LP-000001']);
  });
});

test('every repeated station is checked', async () => {
  await withService(async ({ get, sue }) => {
    assert.strictEqual((await get('/items?station=KGX&station=YRK')).status, 403);
    assert.strictEqual((await get('/items.csv?station=KGX&station=YRK')).status, 403);
    const both = await (await get('/items?station=KGX&station=YRK', sue)).json();
    assert.strictEqual(both.total, 3);
  });
});

test('single-valued parameters given twice are refused', async () => {
  await withService(async ({ get, base, kim }) => {
    for (const query of ['limit=5&limit=1000', 'q=a&q=b', 'offset=0&offset=1']) {
      assert.strictEqual((await get(`/items?${query}`)).status, 400, query);
    }
    const dispose = await fetch(`${base}/items/dispose?olderThan=90&olderThan=0`, { method: 'POST', headers: { authorization: `Bearer ${kim}` } });
    assert.strictEqual(dispose.status, 400);
  });
});

test('supervisors see every station', async () => {
  await withService(async ({ get, sue }) => {
    const body = await (await get('/items', sue)).json();
    assert.strictEqual(body.total, 3);
  });
});

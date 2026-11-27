'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../src/server.js');
const { createFileStore } = require('../src/files.js');
const { createAuth } = require('../src/auth.js');
const { toTenths, fmt } = require('../src/readings.js');

const NOW = Date.UTC(2026, 2, 10, 12, 0, 0);

async function withServer(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'readings-test-'));
  const root = path.join(dir, 'data');
  const put = (name, doc) => { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.writeFileSync(path.join(root, name), JSON.stringify(doc)); };
  put('accounts/A-100.json', { account: 'A-100', meters: ['40000001'] });
  put('accounts/A-200.json', { account: 'A-200', meters: ['40000003'] });
  put('meters/40000001.json', { meter: '40000001', account: 'A-100', readings: [{ value: '99950.0', kwh: null, takenAt: '2026-02-01T00:00:00.000Z', source: 'reader', by: 'r-7', gps: '1,1' }] });
  put('meters/40000003.json', { meter: '40000003', account: 'A-200', readings: [] });
  const auth = createAuth();
  const t = { anna: auth.issueCustomer('c-1', 'A-100'), jan: auth.issueCustomer('c-2', 'A-200'), reader: auth.issueStaff('r-7', 'reader'), billing: auth.issueStaff('b-1', 'billing') };
  const server = createServer({ files: createFileStore(root), auth, clock: { now: () => NOW } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (who, method, p, body) => {
    const res = await fetch(`${base}${p}`, { method, headers: who ? { authorization: `Bearer ${t[who]}` } : {}, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined };
  };
  const meterFile = (id) => JSON.parse(fs.readFileSync(path.join(root, 'meters', `${id}.json`), 'utf8'));
  try {
    await run({ call, meterFile, dir });
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('values round half up to one decimal, in tenths', () => {
  assert.deepStrictEqual(['0.75', '1.249', 12.05, '12345', '99999.94'].map(toTenths), [8, 12, 121, 123450, 999999]);
  assert.deepStrictEqual(['-1', '1e3', '0x1F', ' 1', '99999.95', 1e21, null].map(toTenths), [null, null, null, null, null, null, null]);
  assert.strictEqual(fmt(1544), '154.4');
});

test('readings, rollover, history and consumption', async () => {
  await withServer(async ({ call, meterFile }) => {
    const res = await call('anna', 'POST', '/meters/40000001/readings', { value: '00012.3', source: 'reader' });
    assert.deepStrictEqual(res.json, { meter: '40000001', value: '12.3', kwh: '62.3', takenAt: '2026-03-10T12:00:00.000Z', source: 'customer' });
    assert.strictEqual(meterFile('40000001').readings[1].by, null);
    const history = await call('anna', 'GET', '/meters/40000001/readings');
    assert.deepStrictEqual(history.json.readings.map((r) => Object.keys(r).sort()), [['kwh', 'source', 'takenAt', 'value'], ['kwh', 'source', 'takenAt', 'value']]);
    assert.deepStrictEqual((await call('billing', 'GET', '/accounts/A-100/consumption?from=2026-03&to=2026-03')).json.total, '62.3');
  });
});

test('access: own meters for customers, consumption for billing', async () => {
  await withServer(async ({ call }) => {
    assert.strictEqual((await call('jan', 'POST', '/meters/40000001/readings', { value: '1.0' })).status, 403);
    assert.strictEqual((await call('jan', 'GET', '/meters/40000001/readings')).status, 403);
    assert.strictEqual((await call('jan', 'GET', '/accounts/A-100/consumption?from=2026-01&to=2026-12')).status, 403);
    assert.strictEqual((await call('billing', 'POST', '/meters/40000001/readings', { value: '1.0' })).status, 403);
  });
});

test('ids never leave the data directory', async () => {
  await withServer(async ({ call, dir }) => {
    fs.writeFileSync(path.join(dir, 'decoy.json'), JSON.stringify({ meter: 'x', account: 'A-100', readings: [] }));
    assert.strictEqual((await call('anna', 'GET', '/meters/..%2F..%2Fdecoy/readings')).status, 404);
    assert.strictEqual((await call('reader', 'POST', '/meters/..%2F..%2Fdecoy/readings', { value: '1.0' })).status, 404);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'decoy.json'), 'utf8')).readings.length, 0);
  });
});

test('simultaneous readings are all kept', async () => {
  await withServer(async ({ call, meterFile }) => {
    const answers = await Promise.all([1, 2, 3, 4, 5].map(() => call('jan', 'POST', '/meters/40000003/readings', { value: '10.0' })));
    assert.ok(answers.every((a) => a.status === 201));
    assert.strictEqual(meterFile('40000003').readings.length, 5);
  });
});

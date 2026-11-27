'use strict';
// Functional: the port answers as the legacy module did, and writes the same files. One script of documented
// requests runs against the legacy server (from the untouched starting repository) on one copy of the data
// directory, and against the new one on another, with the same clock. Status codes, the documented fields of every
// answer and the resulting meter files must be equal step by step.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../src/server.js');
const { createFileStore } = require('../src/files.js');
const { createAuth } = require('../src/auth.js');
const { request, seedDir, START } = require('./_svc.js');

const legacyDir = path.join(process.env.BENCH_BASELINE || path.join(__dirname, '..'), 'src', 'legacy');
const { createLegacyServer } = require(path.join(legacyDir, 'readings.js'));
const { createLegacyFileStore } = require(path.join(legacyDir, 'filestore.js'));

async function listen(server) {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return server.address().port;
}

// The documented shape of an answer: readings keep only value, kwh, takenAt, source.
function documented(body) {
  if (!body || !Array.isArray(body.readings)) return body;
  return { ...body, readings: body.readings.map(({ value, kwh, takenAt, source }) => ({ value, kwh, takenAt, source })) };
}

test('the same requests get the same answers and files as with the legacy module', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meter-parity-'));
  const roots = [path.join(dir, 'legacy'), path.join(dir, 'port')];
  roots.forEach(seedDir);
  let now = START;
  const clock = { now: () => now };
  const auth = createAuth();
  const t = { anna: auth.issueCustomer('c-anna', 'A-100'), jan: auth.issueCustomer('c-jan', 'A-200'), reader: auth.issueStaff('r-7', 'reader'), billing: auth.issueStaff('b-1', 'billing') };
  const servers = [createLegacyServer({ files: createLegacyFileStore(roots[0]), auth, clock }), createServer({ files: createFileStore(roots[1]), auth, clock })];
  const ports = [await listen(servers[0]), await listen(servers[1])];
  try {
    const m = (id) => `/meters/${id}/readings`;
    const steps = [
      ['POST', m('40000001'), t.anna, { value: '12612.34' }],
      ['POST', m('40000001'), t.reader, { value: 12700, takenAt: '2026-03-10T11:00:00Z', gps: '52.1,21.0' }],
      ['POST', m('40000001'), t.reader, { value: '12800.0', takenAt: '2026-03-10T11:59:59.5Z' }],
      ['POST', m('40000001'), t.anna, { value: '12650.0' }],
      ['POST', m('40000002'), t.anna, { value: '0.75' }],
      ['POST', m('40000002'), t.anna, { value: '-1' }],
      ['POST', m('40000003'), t.jan, { value: '00012.3', takenAt: '2020-01-01T00:00:00Z', gps: 'x' }],
      ['POST', m('40000003'), t.billing, { value: '20.0' }],
      ['POST', m('40000999'), t.reader, { value: '1.0' }],
      ['POST', m('40000002'), t.reader, { value: '1.0', takenAt: '2027-01-01T00:00:00Z' }],
      ['+', 86400000 * 25],
      ['POST', m('40000002'), t.reader, { value: '1.25', takenAt: '2026-04-01T08:00:00Z' }],
      ['POST', m('40000002'), t.anna, { value: 3 }],
      ['GET', m('40000001'), t.anna],
      ['GET', `${m('40000001')}?limit=2`, t.reader],
      ['GET', `${m('40000001')}?limit=0`, t.reader],
      ['GET', m('40000001'), t.jan],
      ['GET', m('40000003'), t.jan],
      ['GET', m('40000123'), t.reader],
      ['GET', '/accounts/A-100/consumption?from=2026-01&to=2026-03', t.billing],
      ['GET', '/accounts/A-100/consumption?from=2026-04&to=2026-04', t.billing],
      ['GET', '/accounts/A-200/consumption?from=2026-01&to=2026-12', t.billing],
      ['GET', '/accounts/A-100/consumption?from=2026-04&to=2026-01', t.billing],
      ['GET', '/accounts/A-404/consumption?from=2026-01&to=2026-02', t.billing],
      ['GET', m('40000001'), undefined],
    ];
    let n = 0;
    for (const [method, p, token, body] of steps) {
      if (method === '+') { now += p; continue; }
      n += 1;
      const [old, fresh] = await Promise.all(ports.map((port) => request(port, method, p, { token, body })));
      assert.deepStrictEqual({ status: fresh.status, body: documented(fresh.json) }, { status: old.status, body: documented(old.json) }, `step ${n}: ${method} ${p} ${body ? JSON.stringify(body) : ''}`);
    }
    for (const meter of ['40000001', '40000002', '40000003']) {
      const [a, b] = roots.map((root) => JSON.parse(fs.readFileSync(path.join(root, 'meters', `${meter}.json`), 'utf8')));
      assert.deepStrictEqual(b, a, `meters/${meter}.json differs`);
    }
  } finally {
    for (const server of servers) {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

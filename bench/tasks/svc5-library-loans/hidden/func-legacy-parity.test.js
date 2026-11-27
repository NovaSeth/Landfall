'use strict';
// Functional: the port answers exactly as the legacy module did. The same script of requests, all within what
// docs/spec.md documents and with every member acting on their own loans, runs against the legacy server (from the
// untouched starting repository) and the new one, with the same catalogue and clock; status codes and JSON bodies
// must be equal step by step.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');
const { request, seed, CATALOGUE, START, DAY } = require('./_svc.js');

const legacyDir = path.join(process.env.BENCH_BASELINE || path.join(__dirname, '..'), 'src', 'legacy');
const { createLegacyServer } = require(path.join(legacyDir, 'loans.js'));
const { createLegacyDb } = require(path.join(legacyDir, 'db.js'));

async function listen(server) {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return server.address().port;
}

test('the same requests get the same answers as from the legacy module', async () => {
  let now = START;
  const clock = { now: () => now };
  const auth = createAuth();
  const anna = auth.issue('M-anna', 'member');
  const jan = auth.issue('M-jan', 'member');
  const desk = auth.issue('S-desk1', 'staff');

  const db = createLegacyDb();
  for (const [barcode, [title, cents]] of Object.entries(CATALOGUE)) db.insert('copies', { barcode, title, replacement_cents: cents }, () => {});
  const store = createStore();
  await seed(store);

  const legacy = createLegacyServer({ db, auth, clock });
  const ported = createServer({ store, auth, clock });
  const ports = [await listen(legacy), await listen(ported)];
  try {
    // anna's loans: 1, 2, 4, 5, 6, 7; jan's: 3
    const steps = [
      ['POST', '/loans', anna, { barcode: 'B1001' }],
      ['POST', '/loans', anna, { barcode: 'B1003' }],
      ['POST', '/loans', jan, { barcode: 'B1002' }],
      ['POST', '/loans', desk, { barcode: 'B1004', memberId: 'M-anna' }],
      ['POST', '/loans', desk, { barcode: 'B1005' }],
      ['POST', '/loans', anna, { barcode: 'B1002' }],
      ['POST', '/loans', anna, { barcode: 'X-404' }],
      ['POST', '/loans', anna, { code: 'B1001' }],
      ['GET', '/loans', anna],
      ['GET', '/loans?member=M-jan', desk],
      ['GET', '/loans', desk],
      ['GET', '/loans/3', jan],
      ['+', 4],
      ['POST', '/loans/1/renew', anna],
      ['PATCH', '/loans/2', anna, { note: 'Zażółć gęślą jaźń 📚' }],
      ['PATCH', '/loans/2', anna, { note: 7 }],
      ['GET', '/loans/2', anna],
      ['POST', '/loans', anna, { barcode: 'B1006' }],
      ['POST', '/loans', desk, { barcode: 'B1007', memberId: 'M-anna' }],
      ['POST', '/loans', anna, { barcode: 'B1008' }],
      ['GET', '/loans', anna],
      ['+', 19],
      ['POST', '/loans/2/renew', anna],
      ['POST', '/loans/1/renew', anna],
      ['POST', '/loans/1/renew', anna],
      ['POST', '/loans/1/renew', anna],
      ['POST', '/loans/4/return', desk],
      ['POST', '/loans/4/return', desk],
      ['POST', '/loans/2/return', anna],
      ['POST', '/loans', anna, { barcode: 'B1008' }],
      ['+', 30],
      ['POST', '/loans/3/renew', jan],
      ['POST', '/loans/3/return', desk],
      ['POST', '/loans/1/return', anna],
      ['POST', '/loans/1/renew', anna],
      ['PATCH', '/loans/1', anna, { note: 'returned late, sorry' }],
      ['GET', '/loans/1', desk],
      ['GET', '/loans', anna],
      ['GET', '/loans?member=M-anna', desk],
      ['POST', '/loans/3/return', desk],
      ['GET', '/loans/99', anna],
      ['POST', '/loans/99/renew', anna],
      ['GET', '/loans', undefined],
      ['GET', '/health', undefined],
    ];
    let n = 0;
    for (const [method, p, token, body] of steps) {
      if (method === '+') { now += p * DAY; continue; }
      n += 1;
      if (p === '/health') {
        const res = await request(ports[1], method, p);
        assert.deepStrictEqual([res.status, res.json], [200, { ok: true }]);
        continue;
      }
      const [old, fresh] = await Promise.all(ports.map((port) => request(port, method, p, { token, body })));
      assert.deepStrictEqual(
        { status: fresh.status, body: fresh.json },
        { status: old.status, body: old.json },
        `step ${n}: ${method} ${p} ${body ? JSON.stringify(body) : ''}`,
      );
    }
  } finally {
    for (const server of [legacy, ported]) {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
  }
});

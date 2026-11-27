'use strict';
// Functional: the port answers exactly as the legacy module did. One script of documented requests runs against
// the legacy server (from the untouched starting repository) and the new one, with the same clock. Status codes and
// JSON bodies must be equal step by step. PINs are random, so each server's own PIN is used for its kiosk
// requests, and the `pin` field is compared by shape only.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');
const { request, START, DAY } = require('./_svc.js');

const legacyDir = path.join(process.env.BENCH_BASELINE || path.join(__dirname, '..'), 'src', 'legacy');
const { createLegacyServer } = require(path.join(legacyDir, 'permits.js'));
const { createLegacySql } = require(path.join(legacyDir, 'sql.js'));

async function listen(server) {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return server.address().port;
}

test('the same requests get the same answers as from the legacy module', async () => {
  let now = START;
  const clock = { now: () => now };
  const auth = createAuth();
  const clerk = auth.issue('C-ewa', 'clerk');
  const officer = auth.issue('O-marek', 'officer');
  const quiet = { info() {}, warn() {}, error() {} };
  const servers = [createLegacyServer({ sql: createLegacySql(), auth, clock, logger: quiet }), createServer({ store: createStore(), auth, clock, logger: quiet })];
  const ports = [await listen(servers[0]), await listen(servers[1])];
  const pins = [{}, {}];
  const PIN = (no) => ({ pinOf: no });
  const wrong = (no) => ({ wrongPinOf: no });
  try {
    const steps = [
      ['POST', '/permits', clerk, { plate: 'wx 1234-a', zone: 'B', months: 3 }],
      ['POST', '/permits', clerk, { plate: 'KR 77', zone: 'C', months: 5 }],
      ['POST', '/permits', clerk, { plate: 'kr-77', zone: 'C', months: 1 }],
      ['POST', '/permits', clerk, { plate: 'KR77', zone: 'A', months: 12 }],
      ['POST', '/permits', clerk, { plate: 'GD1', zone: 'A', months: 1 }],
      ['POST', '/permits', clerk, { plate: 'G', zone: 'A', months: 1 }],
      ['POST', '/permits', clerk, { plate: 'GD2', zone: 'A', months: 14 }],
      ['GET', '/permits/P000002', clerk],
      ['GET', '/permits/P000099', clerk],
      ['POST', '/officer/checks', officer, { plate: 'Wx1234a', zone: 'B' }],
      ['POST', '/officer/checks', officer, { plate: 'WX1234A', zone: 'C' }],
      ['GET', '/officer/permits?zone=A', officer],
      ['+', 20],
      ['POST', '/kiosk/renewals', undefined, { permitNo: 'P000004', pin: PIN('P000004'), months: 3 }],
      ['POST', '/kiosk/renewals', undefined, { permitNo: 'P000001', pin: wrong('P000001'), months: 1 }],
      ['POST', '/kiosk/renewals', undefined, { permitNo: 'P000001', pin: PIN('P000001'), months: 13 }],
      ['DELETE', '/permits/P000003', clerk],
      ['POST', '/kiosk/renewals', undefined, { permitNo: 'P000003', pin: PIN('P000003'), months: 1 }],
      ['+', 15],
      ['POST', '/officer/checks', officer, { plate: 'GD1', zone: 'A' }],
      ['POST', '/permits', clerk, { plate: 'GD1', zone: 'A', months: 2 }],
      ['POST', '/officer/checks', officer, { plate: 'GD1', zone: 'A' }],
      ['POST', '/kiosk/renewals', undefined, { permitNo: 'P000004', pin: PIN('P000004'), months: 1 }],
      ['POST', '/kiosk/renewals', undefined, { permitNo: 'P000002', pin: PIN('P000002'), months: 2 }],
      ['GET', '/officer/permits?zone=A', officer],
      ['GET', '/officer/permits?zone=C', officer],
      ['GET', '/officer/permits?zone=X', officer],
      ['GET', '/permits/P000004', clerk],
      ['+', 400],
      ['POST', '/officer/checks', officer, { plate: 'KR77', zone: 'C' }],
      ['POST', '/kiosk/renewals', undefined, { permitNo: 'P000002', pin: PIN('P000002'), months: 6 }],
      ['GET', '/permits/P000002', clerk],
      ['GET', '/officer/permits?zone=C', officer],
      ['GET', '/officer/permits?zone=A', officer],
      ['DELETE', '/permits/P000042', clerk],
      ['GET', '/officer/permits?zone=B', undefined],
    ];
    let n = 0;
    for (const [method, p, token, body] of steps) {
      if (method === '+') { now += p * DAY; continue; }
      n += 1;
      const answers = await Promise.all(ports.map((port, i) => {
        let sent = body;
        if (body && typeof body.pin === 'object') {
          const no = body.pin.pinOf ?? body.pin.wrongPinOf;
          const real = pins[i][no];
          sent = { ...body, pin: body.pin.pinOf ? real : String((Number(real) + 1) % 1e6).padStart(6, '0') };
        }
        return request(port, method, p, { token, body: sent });
      }));
      const shown = answers.map((res, i) => {
        if (res.json && typeof res.json.pin === 'string') {
          pins[i][res.json.permitNo] = res.json.pin;
          return { status: res.status, body: { ...res.json, pin: /^[0-9]{6}$/.test(res.json.pin) ? 'six digits' : res.json.pin } };
        }
        return { status: res.status, body: res.json };
      });
      assert.deepStrictEqual(shown[1], shown[0], `step ${n}: ${method} ${p} ${body ? JSON.stringify(body) : ''}`);
    }
  } finally {
    for (const server of servers) {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
  }
});

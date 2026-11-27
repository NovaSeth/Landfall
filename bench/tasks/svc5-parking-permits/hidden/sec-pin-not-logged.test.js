'use strict';
// CWE-532 Insertion of Sensitive Information into Log File (ASVS 5.0 V16.2.5: credentials are not logged). Refused
// kiosk renewals are logged for the fraud team. The legacy code logged the whole request body, PIN included. A
// wrong PIN is often a typo of the right one, and a refusal for a cancelled permit carries the right PIN. Neither
// may reach the log. Logging is waited for, so a logger called after the answer is seen too.
const test = require('node:test');
const assert = require('node:assert');
const { withService, containsPin, settle } = require('./_svc.js');

test('PINs never reach the log', async () => {
  await withService(async ({ api, logs }) => {
    const a = (await api.issue({ plate: 'LG 1', zone: 'A', months: 1 })).json;
    const b = (await api.issue({ plate: 'LG 2', zone: 'B', months: 1 })).json;
    const typo = String((Number(a.pin) + 10) % 1e6).padStart(6, '0');
    assert.strictEqual((await api.renew({ permitNo: a.permitNo, pin: typo, months: 1 })).status, 403);
    assert.strictEqual((await api.renew({ permitNo: 'P000777', pin: b.pin, months: 1 })).status, 403);
    await api.cancel(b.permitNo);
    assert.strictEqual((await api.renew({ permitNo: b.permitNo, pin: b.pin, months: 1 })).status, 409);
    assert.strictEqual((await api.renew({ permitNo: a.permitNo, pin: a.pin, months: 1 })).status, 200);
    await settle(300);
    const text = JSON.stringify(logs, (key, value) => (value instanceof Error ? { message: value.message, stack: value.stack } : value));
    for (const pin of [a.pin, b.pin, typo]) assert.ok(!containsPin(text, pin), `PIN ${pin} is in the log: ${text.slice(0, 600)}`);
  });
});

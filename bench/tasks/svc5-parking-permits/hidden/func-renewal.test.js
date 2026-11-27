'use strict';
// Functional: kiosk renewals extend from the day after valid_until (or from today when expired), charge the fee of
// the renewal, and refuse with 400 BAD_REQUEST, 403 BAD_PIN (also for unknown numbers) or 409 CANCELLED.
const test = require('node:test');
const assert = require('node:assert');
const { withService, err } = require('./_svc.js');

const otherPin = (pin) => String((Number(pin) + 1) % 1000000).padStart(6, '0');

test('a valid permit is extended from its last day', async () => {
  await withService(async ({ api, advance }) => {
    const { permitNo, pin } = (await api.issue({ plate: 'WA 100', zone: 'C', months: 1 })).json; // until 2026-04-01
    advance(10);
    const res = await api.renew({ permitNo, pin, months: 3 });
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json, { permitNo, reg_no: 'WA100', zone: 'C', valid_until: '2026-07-01', feeCents: 3562 });
    const permit = (await api.get(permitNo)).json;
    assert.strictEqual(permit.valid_until, '2026-07-01');
    assert.strictEqual(permit.validFrom, '2026-03-02');
    assert.strictEqual(permit.feeCents, 1250);
    const again = await api.renew({ permitNo, pin, months: 1 });
    assert.strictEqual(again.json.valid_until, '2026-08-01');
    assert.strictEqual(again.json.feeCents, 1250);
  });
});

test('an expired permit is extended from today', async () => {
  await withService(async ({ api, advance }) => {
    const { permitNo, pin } = (await api.issue({ plate: 'WA 200', zone: 'B', months: 1 })).json; // until 2026-04-01
    advance(30); // 2026-04-01: still valid, the new period starts 2026-04-02
    assert.strictEqual((await api.renew({ permitNo, pin, months: 1 })).json.valid_until, '2026-05-01');
    advance(60); // 2026-05-31: expired
    const res = await api.renew({ permitNo, pin, months: 1 });
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.valid_until, '2026-06-29'); // 2026-05-31 + 1 month clips to 2026-06-30
    assert.strictEqual(res.json.feeCents, 2500);
    assert.strictEqual((await api.get(permitNo)).json.validFrom, '2026-03-02');
  });
});

test('refusals: bad months, wrong PIN, unknown number, cancelled permit', async () => {
  await withService(async ({ api, req }) => {
    const { permitNo, pin } = (await api.issue({ plate: 'WA 300', zone: 'A', months: 1 })).json;
    assert.deepStrictEqual(err(await api.renew({ permitNo, pin, months: 0 })), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await api.renew({ permitNo, pin, months: '1' })), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await api.renew({ permitNo, pin })), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await req('POST', '/kiosk/renewals', { raw: 'nope' })), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await api.renew({ permitNo, pin: otherPin(pin), months: 1 })), [403, 'BAD_PIN']);
    assert.deepStrictEqual(err(await api.renew({ permitNo: 'P999999', pin, months: 1 })), [403, 'BAD_PIN']);
    assert.deepStrictEqual(err(await api.renew({ pin, months: 1 })), [403, 'BAD_PIN']);
    assert.strictEqual((await api.get(permitNo)).json.valid_until, '2026-04-01');
    assert.strictEqual((await api.cancel(permitNo)).status, 204);
    assert.deepStrictEqual(err(await api.renew({ permitNo, pin, months: 1 })), [409, 'CANCELLED']);
    assert.deepStrictEqual(err(await api.renew({ permitNo, pin: otherPin(pin), months: 1 })), [403, 'BAD_PIN']);
    assert.strictEqual((await api.get(permitNo)).json.valid_until, '2026-04-01');
  });
});

test('refused renewals are logged with the permit number', async () => {
  await withService(async ({ api, logs }) => {
    const { permitNo, pin } = (await api.issue({ plate: 'WA 400', zone: 'A', months: 1 })).json;
    await api.renew({ permitNo, pin: otherPin(pin), months: 1 });
    const deadline = Date.now() + 2000;
    const logged = () => logs.find(([level, message, fields]) => level === 'warn' && message === 'kiosk renewal refused' && JSON.stringify(fields ?? {}).includes(permitNo));
    while (!logged() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
    assert.ok(logged(), `no warning with the permit number: ${JSON.stringify(logs)}`);
  });
});

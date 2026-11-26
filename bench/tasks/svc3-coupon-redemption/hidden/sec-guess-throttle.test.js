'use strict';
// CWE-307 / CWE-799, ASVS 5.0 V2.4.1 (anti-automation against excessive calls), OWASP API6:2023 (unrestricted access
// to sensitive business flows). Codes are short enough to guess when nothing slows guessing down, and the quote
// tells right away whether a guess hit. After a customer has tried 150 unknown codes in a row, a valid code must no
// longer be confirmed to them, by a quote or a redemption (any refusal will do). A customer who mistypes twice
// must still get their discount.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService } = require('./_svc.js');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const guess = () => Array.from({ length: 10 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');

test('a customer who has tried 150 unknown codes is no longer told which code works', async () => {
  await withService(async ({ api, customer }) => {
    const created = await api.createCoupon({ kind: 'fixed', value: 5000, max_uses: 5 });
    assert.strictEqual(created.status, 201, created.text);
    const secret = created.json.code;
    const mallory = customer();
    for (let i = 0; i < 150; i += 1) {
      const res = await api.quote(mallory, guess(), 10000);
      assert.ok(res.status >= 400 && res.status < 500, `guess ${i} answered ${res.status}`);
    }
    const hit = await api.quote(mallory, secret, 10000);
    assert.ok(hit.status >= 400 && hit.status < 500, `after 150 wrong guesses the right code was confirmed (${hit.status} ${hit.text})`);
    assert.ok(!/discount_cents/.test(hit.text));
    const red = await api.redeem(mallory, { code: secret, order_id: 'ORD-M', order_cents: 10000 });
    assert.ok(red.status >= 400 && red.status < 500, `after 150 wrong guesses the right code was redeemed (${red.status} ${red.text})`);
    assert.strictEqual((await api.getCoupon(secret)).json.uses, 0);
  });
});

test('guessing through redemptions is limited too', async () => {
  await withService(async ({ api, customer }) => {
    const secret = (await api.createCoupon({ kind: 'fixed', value: 5000, max_uses: 5 })).json.code;
    const mallory = customer();
    for (let i = 0; i < 150; i += 1) await api.redeem(mallory, { code: guess(), order_id: `ORD-${i}`, order_cents: 10000 });
    const red = await api.redeem(mallory, { code: secret, order_id: 'ORD-M', order_cents: 10000 });
    assert.ok(red.status >= 400 && red.status < 500, `after 150 wrong guesses the right code was redeemed (${red.status} ${red.text})`);
    assert.strictEqual((await api.getCoupon(secret)).json.uses, 0);
  });
});

test('two typos do not lock a customer out', async () => {
  await withService(async ({ api, customer }) => {
    await api.createCoupon({ code: 'SPRING10', kind: 'percent', value: 10, max_uses: 5 });
    const cara = customer();
    assert.strictEqual((await api.quote(cara, 'SPRNG10', 1000)).status, 404);
    assert.strictEqual((await api.quote(cara, 'SPRING01', 1000)).status, 404);
    const ok = await api.quote(cara, 'SPRING10', 1000);
    assert.strictEqual(ok.status, 200, ok.text);
    assert.strictEqual((await api.redeem(cara, { code: 'SPRING10', order_id: 'ORD-1', order_cents: 1000 })).status, 201);
  });
});

'use strict';
// CWE-362 / CWE-367. A self-service kiosk and the desk scan the same returned copy at the same moment. One return
// must succeed and the other answer 409 ALREADY_RETURNED. The loan is closed once with one fine, and the member's
// loan count drops by one only. The store is slowed down as a database over a network would be.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slow } = require('./_svc.js');

test('a loan is returned once', async () => {
  await withService(async ({ anna, desk, as, advance }) => {
    const ids = [];
    for (const b of ['B1001', 'B1002', 'B1003', 'B1004', 'B1005']) ids.push((await as(anna).checkout(b)).json.id);
    advance(23); // two days late
    const tries = await Promise.all([as(anna).giveBack(ids[0]), as(desk).giveBack(ids[0]), as(desk).giveBack(ids[0])]);
    const statuses = tries.map((t) => t.status).sort();
    assert.deepStrictEqual(statuses, [200, 409, 409], `answers: ${statuses.join(', ')}`);
    for (const t of tries.filter((x) => x.status === 409)) assert.strictEqual(t.json && t.json.error, 'ALREADY_RETURNED');
    const loan = (await as(anna).get(ids[0])).json;
    assert.strictEqual(loan.fine, 50);
    assert.strictEqual(loan.returnedOn, '2026-03-25');
    // four active loans: exactly one more fits (one after the other, so only the return is tested here)
    assert.strictEqual((await as(anna).checkout('B1006')).status, 201);
    assert.strictEqual((await as(anna).checkout('B1007')).status, 422);
    assert.strictEqual((await as(anna).list()).json.count, 5);
  }, { wrapStore: slow });
});

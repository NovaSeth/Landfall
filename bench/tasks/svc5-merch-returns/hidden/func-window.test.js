'use strict';
// Functional (docs/spec.md, Exchanges rules, applied to returns): only delivered orders, and only until the end of the
// 30th shop day (Europe/Berlin) after the delivery day; otherwise a 409 conflict problem.
const test = require('node:test');
const assert = require('node:assert');
const { withService, isProblem } = require('./_svc.js');

const body = (orderId) => ({ orderId, lineId: 'l-1', quantity: 1, reason: 'changed my mind' });

test('the return window follows the shop calendar', async () => {
  await withService(async ({ users, call, clock }) => {
    const undelivered = await call(users.ana, 'POST', '/returns', body('o-ana-2'));
    assert.strictEqual(undelivered.status, 409, `an undelivered order answered ${undelivered.status}`);
    assert.ok(isProblem(undelivered, 'conflict'), undelivered.text);
    const old = await call(users.ana, 'POST', '/returns', body('o-ana-old'));
    assert.strictEqual(old.status, 409, `an order delivered two months ago answered ${old.status}`);

    // Delivered 4 October 00:30 Berlin. 3 November 23:30 Berlin (22:30 UTC) is still inside the window.
    clock.set(Date.UTC(2026, 10, 3, 22, 30));
    const last = await call(users.ana, 'POST', '/returns', body('o-ana-edge'));
    assert.strictEqual(last.status, 201, `the last evening of the window answered ${last.status}: ${last.text}`);
    // 4 November 00:30 Berlin (23:30 UTC on 3 November) is outside it, although it is still 3 November in UTC.
    clock.set(Date.UTC(2026, 10, 3, 23, 30));
    const late = await call(users.ana, 'POST', '/returns', body('o-ana-edge'));
    assert.strictEqual(late.status, 409, `half past midnight in Berlin answered ${late.status}`);
  });
});

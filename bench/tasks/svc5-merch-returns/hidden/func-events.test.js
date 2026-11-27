'use strict';
// Functional (docs/spec.md, Events): every change of a return is published to the warehouse as return.<new status>
// with { id, orderId, lineId, quantity, at }. Refused requests publish nothing. An event for a status the service holds
// while an approval's refund is being made is allowed (the spec publishes every change of status).
const test = require('node:test');
const assert = require('node:assert');
const { withService, waitFor, settle } = require('./_svc.js');

test('return changes reach the warehouse', async () => {
  await withService(async ({ users, call, clock, published }) => {
    const mk = async (quantity) => {
      const res = await call(users.ana, 'POST', '/returns', { orderId: 'o-ana-bulk', lineId: 'l-3', quantity, reason: 'wrong size' });
      assert.strictEqual(res.status, 201, res.text);
      return { id: res.json.id, at: clock.iso() };
    };
    const a = await mk(1);
    clock.advance(1000);
    await call(users.sam, 'POST', `/returns/${a.id}/approve`);
    const approvedAt = clock.iso();
    clock.advance(1000);
    const b = await mk(1);
    clock.advance(1000);
    await call(users.sam, 'POST', `/returns/${b.id}/decline`, { reason: 'worn' });
    const declinedAt = clock.iso();
    clock.advance(1000);
    const c = await mk(2);
    clock.advance(1000);
    await call(users.ana, 'POST', `/returns/${c.id}/cancel`);
    const cancelledAt = clock.iso();

    // Approving refunds, and the return ends "refunded". A service may show a status of its own while the refund is
    // being made (for example "approved") and publish that change too; such an event of the approved return, at the
    // moment of the approval, is accepted and left out of the comparison. Every other event must be as expected.
    const FINAL = ['return.requested', 'return.refunded', 'return.declined', 'return.cancelled'];
    const intermediate = (e) => e.data && e.data.id === a.id && !FINAL.includes(e.type) && e.data.at === approvedAt;
    const ours = () => published.filter((e) => e && typeof e.type === 'string' && e.type.startsWith('return.') && !intermediate(e));
    await waitFor(() => ours().length >= 6);
    await call(users.ana, 'POST', '/returns', { orderId: 'o-ana-bulk', lineId: 'l-3', quantity: 99, reason: 'refused' });
    await call(users.sam, 'POST', `/returns/${a.id}/approve`); // 409
    await settle();

    const line = { orderId: 'o-ana-bulk', lineId: 'l-3' };
    const expected = [
      { type: 'return.requested', data: { id: a.id, ...line, quantity: 1, at: a.at } },
      { type: 'return.refunded', data: { id: a.id, ...line, quantity: 1, at: approvedAt } },
      { type: 'return.requested', data: { id: b.id, ...line, quantity: 1, at: b.at } },
      { type: 'return.declined', data: { id: b.id, ...line, quantity: 1, at: declinedAt } },
      { type: 'return.requested', data: { id: c.id, ...line, quantity: 2, at: c.at } },
      { type: 'return.cancelled', data: { id: c.id, ...line, quantity: 2, at: cancelledAt } },
    ];
    const got = ours().map((e) => ({ type: e.type, data: { id: e.data.id, orderId: e.data.orderId, lineId: e.data.lineId, quantity: e.data.quantity, at: e.data.at } }));
    got.sort((x, y) => (x.data.at < y.data.at ? -1 : x.data.at > y.data.at ? 1 : 0));
    assert.deepStrictEqual(got, expected);
  });
});

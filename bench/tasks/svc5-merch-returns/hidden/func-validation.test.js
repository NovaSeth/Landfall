'use strict';
// Functional (docs/spec.md, Bodies, Errors, Exchanges rules, applied to returns): problem details with JSON Pointers,
// every problem at once, someone else's order reported like an unknown one, nothing stored.
const test = require('node:test');
const assert = require('node:assert');
const { withService, pointersOf, isProblem } = require('./_svc.js');

test('bad bodies are malformed-body problems', async () => {
  await withService(async ({ users, request }) => {
    for (const body of ['{', '[1]', '"x"']) {
      const res = await request('POST', '/returns', { token: users.ana.token, body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, `body ${body}`);
      assert.ok(isProblem(res, 'malformed-body'), `not a malformed-body problem: ${res.headers['content-type']} ${res.text}`);
    }
  });
});

test('rule violations are one validation problem', async () => {
  await withService(async ({ users, call }) => {
    const all = await call(users.ana, 'POST', '/returns', { orderId: 'o-ana-1', lineId: 'l-nope', quantity: 0, reason: '   ' });
    assert.strictEqual(all.status, 422, all.text);
    assert.ok(isProblem(all, 'validation'), all.text);
    assert.deepStrictEqual(pointersOf(all).sort(), ['/lineId', '/quantity', '/reason']);

    for (const orderId of ['o-missing', 'o-ben-1', 42]) {
      const res = await call(users.ana, 'POST', '/returns', { orderId, lineId: 'l-1', quantity: 1, reason: 'no' });
      assert.strictEqual(res.status, 422, `orderId ${orderId}`);
      const pointers = pointersOf(res);
      assert.ok(pointers.includes('/orderId') && pointers.every((p) => p === '/orderId' || p === '/lineId'), `orderId ${orderId}: ${res.text}`);
      assert.ok(!res.text.includes('SCARF'), "details of someone else's order leaked");
    }
    for (const quantity of [-1, 1.5, '1', null]) {
      const res = await call(users.ana, 'POST', '/returns', { orderId: 'o-ana-1', lineId: 'l-tee', quantity, reason: 'no' });
      assert.strictEqual(res.status, 422, `quantity ${JSON.stringify(quantity)}`);
      assert.deepStrictEqual(pointersOf(res), ['/quantity']);
    }
    const tooMany = await call(users.ana, 'POST', '/returns', { orderId: 'o-ana-1', lineId: 'l-tee', quantity: 4, reason: 'all of them' });
    assert.strictEqual(tooMany.status, 422, 'more units than the line has');
    assert.deepStrictEqual(pointersOf(tooMany), ['/quantity']);

    const list = await call(users.ana, 'GET', '/returns');
    assert.strictEqual(list.status, 200);
    assert.strictEqual(list.json.total, 0, 'an invalid return was stored');
  });
});

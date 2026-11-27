'use strict';
// Functional: GET /loans/:id for own loans (active and returned) and for staff; 404 NO_SUCH_LOAN for unknown and
// non-numeric ids; every loan route answers 401 UNAUTHENTICATED without a valid token.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const err = (res) => [res.status, res.json && res.json.error];

test('a member reads their loan; staff read any loan', async () => {
  await withService(async ({ anna, desk, as }) => {
    const created = (await as(anna).checkout('B1002')).json;
    const own = await as(anna).get(created.id);
    assert.strictEqual(own.status, 200, own.text);
    assert.deepStrictEqual(own.json, created);
    const staff = await as(desk).get(created.id);
    assert.strictEqual(staff.status, 200, staff.text);
    assert.deepStrictEqual(staff.json, created);
    await as(desk).giveBack(created.id);
    assert.strictEqual((await as(anna).get(created.id)).json.returnedOn, '2026-03-02');
  });
});

test('unknown and non-numeric ids answer 404 NO_SUCH_LOAN', async () => {
  await withService(async ({ anna, as }) => {
    await as(anna).checkout('B1001');
    assert.deepStrictEqual(err(await as(anna).get(2)), [404, 'NO_SUCH_LOAN']);
    assert.deepStrictEqual(err(await as(anna).get('abc')), [404, 'NO_SUCH_LOAN']);
    assert.deepStrictEqual(err(await as(anna).get('1.5')), [404, 'NO_SUCH_LOAN']);
  });
});

test('every route needs a valid token', async () => {
  await withService(async ({ anna, as, req }) => {
    const id = (await as(anna).checkout('B1001')).json.id;
    const calls = [
      ['POST', '/loans', { barcode: 'B1002' }],
      ['GET', '/loans'],
      ['GET', `/loans/${id}`],
      ['POST', `/loans/${id}/renew`],
      ['POST', `/loans/${id}/return`],
      ['PATCH', `/loans/${id}`, { note: 'x' }],
    ];
    for (const [method, path, body] of calls) {
      assert.deepStrictEqual(err(await req(method, path, { body })), [401, 'UNAUTHENTICATED'], `${method} ${path} without a token`);
      assert.deepStrictEqual(err(await req(method, path, { body, token: 'lib_not-a-real-token' })), [401, 'UNAUTHENTICATED'], `${method} ${path} with a bad token`);
    }
    // nothing changed
    const loan = await as(anna).get(id);
    assert.strictEqual(loan.json.renewals, 0);
    assert.strictEqual(loan.json.returnedOn, null);
    assert.strictEqual(loan.json.note, '');
    assert.strictEqual((await as(anna).list()).json.count, 1);
  });
});

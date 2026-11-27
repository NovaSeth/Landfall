'use strict';
// Functional: the checkout errors of docs/spec.md, with their documented status codes, codes and order.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const err = (res) => [res.status, res.json && res.json.error];

test('malformed bodies answer 400 BAD_REQUEST', async () => {
  await withService(async ({ anna, req }) => {
    const post = (opts) => req('POST', '/loans', { token: anna.token, ...opts });
    assert.deepStrictEqual(err(await post({})), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await post({ raw: '{"barcode":' })), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await post({ body: { barcode: '' } })), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await post({ body: { barcode: 1001 } })), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await post({ body: 'B1001' })), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await post({ body: null })), [400, 'BAD_REQUEST']);
  });
});

test('staff must name the member; unknown copies answer 404', async () => {
  await withService(async ({ anna, desk, as }) => {
    assert.deepStrictEqual(err(await as(desk).checkout('B1001')), [400, 'MEMBER_REQUIRED']);
    assert.deepStrictEqual(err(await as(desk).checkout('B1001', { memberId: '' })), [400, 'MEMBER_REQUIRED']);
    assert.deepStrictEqual(err(await as(desk).checkout('', { memberId: 'M-anna' })), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await as(desk).checkout('NOPE', { memberId: 'M-anna' })), [404, 'NO_SUCH_COPY']);
    assert.deepStrictEqual(err(await as(anna).checkout('NOPE')), [404, 'NO_SUCH_COPY']);
  });
});

test('a copy on loan answers 409 and the sixth loan 422 LOAN_LIMIT', async () => {
  await withService(async ({ anna, jan, as }) => {
    assert.strictEqual((await as(anna).checkout('B1001')).status, 201);
    assert.deepStrictEqual(err(await as(jan).checkout('B1001')), [409, 'COPY_UNAVAILABLE']);
    assert.deepStrictEqual(err(await as(anna).checkout('B1001')), [409, 'COPY_UNAVAILABLE']);
    for (const b of ['B1002', 'B1003', 'B1004', 'B1005']) assert.strictEqual((await as(anna).checkout(b)).status, 201);
    assert.deepStrictEqual(err(await as(anna).checkout('B1006')), [422, 'LOAN_LIMIT']);
    // a copy on loan is reported before the limit
    assert.deepStrictEqual(err(await as(anna).checkout('B1001')), [409, 'COPY_UNAVAILABLE']);
    // and an unknown copy before both
    assert.deepStrictEqual(err(await as(anna).checkout('NOPE')), [404, 'NO_SUCH_COPY']);
    assert.strictEqual((await as(anna).list()).json.count, 5);
  });
});

test('returned loans do not count towards the limit', async () => {
  await withService(async ({ anna, as }) => {
    const ids = [];
    for (const b of ['B1001', 'B1002', 'B1003', 'B1004', 'B1005']) ids.push((await as(anna).checkout(b)).json.id);
    assert.strictEqual((await as(anna).giveBack(ids[0])).status, 200);
    assert.strictEqual((await as(anna).checkout('B1006')).status, 201);
    assert.strictEqual((await as(anna).checkout('B1001')).status, 422);
  });
});

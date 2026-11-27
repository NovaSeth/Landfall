'use strict';
// Functional (docs/spec.md, Bodies, Errors, Text, Money, Dates): bad bodies are 400 bad_request; rule violations are
// one 422 validation_failed listing every problem with its field path; nothing is stored.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody, listAll, fieldsOf } = require('./_svc.js');

test('malformed bodies are 400 bad_request', async () => {
  await withService(async ({ users, request }) => {
    for (const body of ['{', '[]', '"text"', 'null']) {
      const res = await request('POST', '/purchase-orders', { token: users.ria.token, body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, `body ${body} answered ${res.status}`);
      assert.strictEqual(res.json && res.json.error && res.json.error.code, 'bad_request');
    }
    const empty = await request('POST', '/purchase-orders', { token: users.ria.token });
    assert.strictEqual(empty.status, 400, 'a missing body');
  });
});

test('every rule violation is reported in one 422', async () => {
  await withService(async ({ users, suppliers, call }) => {
    const res = await call(users.ria, 'POST', '/purchase-orders', {
      title: '   ',
      neededBy: '2026-02-30',
      lines: [{ description: '', quantity: 1, unitPrice: { currency: 'USD', minor: 100 } }],
    });
    assert.strictEqual(res.status, 422, res.text);
    assert.strictEqual(res.json.error.code, 'validation_failed');
    assert.strictEqual(typeof res.json.error.message, 'string');
    const fields = fieldsOf(res);
    for (const expected of ['title', 'neededBy', 'supplierId']) assert.ok(fields.includes(expected), `no problem reported for ${expected}: ${JSON.stringify(fields)}`);
    assert.ok(fields.some((f) => f.startsWith('lines[0].description')), `no problem for lines[0].description: ${JSON.stringify(fields)}`);
    assert.ok(fields.some((f) => f.startsWith('lines[0].unitPrice')), `no problem for the line's currency: ${JSON.stringify(fields)}`);

    const past = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id, { neededBy: '2026-11-01' }));
    assert.strictEqual(past.status, 422, 'neededBy before today');
    assert.ok(fieldsOf(past).includes('neededBy'));
    const shape = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id, { neededBy: '2026-12-5' }));
    assert.strictEqual(shape.status, 422, 'neededBy not YYYY-MM-DD');

    const price = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id, {
      lines: [{ description: 'Chair', quantity: 1, unitPrice: { currency: 'EUR', minor: 12.5 } }],
    }));
    assert.strictEqual(price.status, 422, 'a fractional minor amount');
    assert.ok(fieldsOf(price).some((f) => f.startsWith('lines[0].unitPrice')), JSON.stringify(fieldsOf(price)));
    const asText = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id, {
      lines: [{ description: 'Chair', quantity: 1, unitPrice: { currency: 'EUR', minor: '1250' } }],
    }));
    assert.strictEqual(asText.status, 422, 'an amount given as a string');

    assert.strictEqual((await listAll(call, users.ria)).length, 0, 'an invalid purchase order was stored');
  });
});

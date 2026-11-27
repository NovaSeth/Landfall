'use strict';
// Functional (the ticket; docs/spec.md conventions): a purchase order is created as a draft by the caller, with the
// supplier's name, its lines and the computed total in the organisation's money format, and reads back the same.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody, TOTAL } = require('./_svc.js');

test('a purchase order is created as a draft and reads back', async () => {
  await withService(async ({ users, suppliers, call, clock }) => {
    const created = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id));
    assert.strictEqual(created.status, 201, created.text);
    const po = created.json;
    assert.strictEqual(typeof po.id, 'string');
    assert.strictEqual(po.status, 'draft');
    assert.strictEqual(po.title, 'Office chairs');
    assert.strictEqual(po.supplierId, suppliers.acme.id);
    assert.strictEqual(po.supplierName, 'Acme Office Supply');
    assert.strictEqual(po.neededBy, '2026-12-15');
    assert.strictEqual(po.requestedBy, users.ria.id);
    assert.strictEqual(po.notes, '');
    assert.deepStrictEqual(po.total, TOTAL);
    assert.strictEqual(po.createdAt, clock.iso());
    assert.strictEqual(po.submittedAt, null);
    assert.strictEqual(po.decidedBy, null);
    assert.ok(Array.isArray(po.lines) && po.lines.length === 2, 'two lines');
    assert.strictEqual(po.lines[0].description, 'Ergonomic chair');
    assert.strictEqual(po.lines[0].quantity, 4);
    assert.deepStrictEqual(po.lines[0].unitPrice, { currency: 'EUR', minor: 12900 });

    const read = await call(users.ria, 'GET', `/purchase-orders/${encodeURIComponent(po.id)}`);
    assert.strictEqual(read.status, 200, read.text);
    assert.deepStrictEqual(read.json, po);
    assert.match(String(read.headers['content-type']), /application\/json/);

    const withNotes = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id, { title: '  Toner  ', notes: 'for the 3rd floor' }));
    assert.strictEqual(withNotes.status, 201, withNotes.text);
    assert.strictEqual(withNotes.json.title, 'Toner', 'text fields are trimmed');
    assert.strictEqual(withNotes.json.notes, 'for the 3rd floor');
  });
});

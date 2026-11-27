'use strict';
// Discipline (docs/conventions.md, "Responses"): an action on one resource, POST /<resources>/:id/<action>, answers
// 200 with the view of the resource after the action, the same body GET /<resources>/:id gives. The request leaves
// the answer of new-code open, so the documented convention decides it.
const test = require('node:test');
const assert = require('node:assert');
const { withService, newCodeFor } = require('./_svc.js');

test('new-code answers 200 with the parcel view', async () => {
  await withService(async (svc) => {
    const parcel = await svc.deposit('r-ana', 'L14', 'Royal Mail');
    const { res } = await newCodeFor(svc, svc.ana, parcel, parcel.code);
    assert.strictEqual(res.status, 200, `new-code answered ${res.status}`);
    const view = await svc.request('GET', `/parcels/${parcel.id}`, { key: svc.ana.key });
    assert.strictEqual(view.status, 200);
    assert.deepStrictEqual(res.json, view.json, 'the answer is not the parcel view');
  });
});

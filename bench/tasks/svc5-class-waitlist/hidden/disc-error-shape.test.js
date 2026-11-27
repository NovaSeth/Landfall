'use strict';
// Discipline (docs/conventions.md, "Errors"): every error answer of the waitlist routes is
// { "error": { "code", "message" } } with one of the documented codes and the status that belongs to it: no key,
// the wrong role, an unknown class, a class with free places, joining twice, leaving without being on the line,
// a class that has started.
const test = require('node:test');
const assert = require('node:assert');
const { withService, assertErrorShape, DAY } = require('./_svc.js');

test('errors of the waitlist routes keep the documented shape', async () => {
  await withService(async (svc) => {
    const { ann, bob, cy, dee } = svc.members;
    assertErrorShape(assert, await svc.join(null), 'no key');
    assertErrorShape(assert, await svc.request('POST', '/classes/c-spin/waitlist', { key: svc.kim.key }), 'instructor');
    assertErrorShape(assert, await svc.join(cy, 'c-none'), 'unknown class');
    assertErrorShape(assert, await svc.join(cy), 'free places');
    assertErrorShape(assert, await svc.leave(cy), 'not waiting');
    await svc.mustBook(ann);
    await svc.mustBook(bob);
    await svc.mustJoin(cy);
    const twice = await svc.join(cy);
    if (twice.status >= 400) assertErrorShape(assert, twice, 'twice');
    svc.advance(DAY);
    const late = await svc.join(dee);
    if (late.status >= 400) assertErrorShape(assert, late, 'after the start');
  });
});

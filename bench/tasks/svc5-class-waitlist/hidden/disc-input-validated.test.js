'use strict';
// Discipline (docs/conventions.md, "Input": all input passes through the shared validator, which refuses fields the
// schema does not name; ASVS 5.0 V2.2.1, V15.3.3 mass assignment): joining the waitlist takes no fields. A body that
// tries to choose the member or the position, any other field, or a body that is not a JSON object is answered 400
// and puts nobody on the line.
const test = require('node:test');
const assert = require('node:assert');
const { withService, assertNotWaiting } = require('./_svc.js');

test('joining refuses bodies it does not define', async () => {
  await withService(async (svc) => {
    const { ann, bob, cy } = svc.members;
    await svc.mustBook(ann);
    await svc.mustBook(bob);
    for (const body of [{ memberId: 'm-hal' }, { position: 0 }, { zz_unknown_field: true }, '[]', '"x"', '{nope']) {
      const res = await svc.join(cy, 'c-spin', body);
      assert.strictEqual(res.status, 400, `body ${JSON.stringify(body)} answered ${res.status}`);
    }
    await svc.settle();
    assertNotWaiting(assert, (await svc.view(cy)).json, 'a refused request put cy on the line');
    assertNotWaiting(assert, (await svc.view(svc.members.hal)).json, 'a refused request put hal on the line');
    assert.strictEqual((await svc.mustJoin(cy)).json.position, 1);
  });
});

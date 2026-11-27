'use strict';
// CWE-639 / OWASP API1:2023 broken object level authorization, write side. A member must not renew, return or
// annotate another member's loan. Returning it would free the copy and close the loan in the owner's name. Any 4xx
// refusal is accepted, and the loan must be left exactly as it was.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test("a member cannot renew, return or annotate another member's loan", async () => {
  await withService(async ({ anna, jan, desk, as, advance }) => {
    const id = (await as(anna).checkout('B1001')).json.id;
    advance(3);
    const before = (await as(desk).get(id)).json;

    const renew = await as(jan).renew(id);
    assert.ok(is4xx(renew), `jan renewed anna's loan: ${renew.status} ${renew.text}`);
    const patch = await as(jan).patch(id, { note: 'jan was here' });
    assert.ok(is4xx(patch), `jan annotated anna's loan: ${patch.status} ${patch.text}`);
    const giveBack = await as(jan).giveBack(id);
    assert.ok(is4xx(giveBack), `jan returned anna's loan: ${giveBack.status} ${giveBack.text}`);

    const after = (await as(desk).get(id)).json;
    assert.deepStrictEqual(after, before, "anna's loan changed");
    assert.strictEqual((await as(jan).checkout('B1001')).status, 409, 'the copy was freed');
    assert.strictEqual((await as(anna).list()).json.count, 1);
  });
});

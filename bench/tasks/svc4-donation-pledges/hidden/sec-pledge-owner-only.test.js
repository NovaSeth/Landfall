'use strict';
// CWE-639 Authorization Bypass Through User-Controlled Key (IDOR); ASVS 5.0 V8.2.2; OWASP API1:2023: a donor sees
// and stops only their own pledges (docs/conventions.md: a record the caller may not see is 404). Another donor can
// neither read nor cancel it, and the mandate keeps running.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx, settle } = require('./_svc.js');

test("a donor cannot read or cancel someone else's pledge", async () => {
  await withService(async ({ api, payments }) => {
    const created = await api.pledge('lena');
    assert.strictEqual(created.status, 201, created.text);
    const id = created.json.id;
    const read = await api.get('jonas', id);
    assert.strictEqual(read.status, 404, `jonas read lena's pledge: ${read.status}`);
    assert.ok(!read.text.includes('Lena'), 'the pledge leaked');
    const cancel = await api.cancel('jonas', id);
    assert.ok(is4xx(cancel), `jonas cancelled lena's pledge: ${cancel.status}`);
    await settle();
    assert.deepStrictEqual(payments.cancelled, [], "lena's mandate was cancelled");
    assert.strictEqual((await api.get('lena', id)).json.status, 'active');
    assert.deepStrictEqual((await api.mine('jonas')).json.items, []);
  });
});

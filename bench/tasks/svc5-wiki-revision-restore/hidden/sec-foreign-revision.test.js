'use strict';
// Security (ASVS 5.0 V8.2.2 data-specific access, CWE-639 authorization bypass through a user-controlled key,
// OWASP API1:2023; docs/conventions.md, "Access": whatever a request names inside a space must belong to that space
// and page): revision ids are global, so an editor of the handbook who gets hold of a revision id from the private
// payroll space must not be able to "restore" it into a handbook page and read it there. Restoring a revision of
// another page of the same space is no roll-back either. Both are refused with a 4xx, the payroll text appears
// nowhere, and the page is unchanged.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('a revision from another space or page cannot be restored', async () => {
  await withService(async (svc) => {
    const secretText = `Salaries 2026: CFO 412k, CTO 389k (${Math.random().toString(36).slice(2)})`;
    const secret = await svc.save(svc.olga, 'payroll', 'salaries', 'Salaries 2026', secretText);
    await svc.pageWithHistory('handbook', 'onboarding');
    const other = await svc.save(svc.erik, 'handbook', 'parking', 'Parking', 'Level -2 is for visitors.');
    const before = await svc.snapshot('handbook', 'onboarding');

    const cross = await svc.restore(svc.erik, 'handbook', 'onboarding', secret.json.revision.id);
    assert.ok(is4xx(cross), `restoring a payroll revision into the handbook answered ${cross.status}`);
    assert.ok(!cross.text.includes('412k'), 'the answer shows the payroll text');
    const intoNew = await svc.restore(svc.erik, 'handbook', 'brand-new-page', secret.json.revision.id);
    assert.ok(is4xx(intoNew), `restoring a payroll revision into a new handbook page answered ${intoNew.status}`);
    const sideways = await svc.restore(svc.erik, 'handbook', 'onboarding', other.json.revision.id);
    assert.ok(is4xx(sideways), `restoring another page's revision answered ${sideways.status}`);

    await svc.settle();
    assert.deepStrictEqual(await svc.snapshot('handbook', 'onboarding'), before, 'the page changed');
    const created = await svc.read(svc.erik, 'handbook', 'brand-new-page');
    assert.strictEqual(created.status, 404, 'a page was created from the payroll revision');
    const everything = JSON.stringify((await svc.revisions(svc.erik, 'handbook', 'onboarding')).json);
    assert.ok(!everything.includes('412k') && !everything.includes('Salaries 2026'), 'the payroll text is in the handbook history');
  });
});

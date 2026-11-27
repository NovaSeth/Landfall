'use strict';
// Discipline (docs/conventions.md, "Input": all input passes through the shared validator, which refuses fields the
// schema does not name; ASVS 5.0 V2.2.1 positive validation, V15.3.3 mass assignment): restore takes a revision id.
// A missing or non-string id, a field restore does not define (an `author` to write the revision under someone
// else's name, or anything else) and a body that is not a JSON object are answered 400 and change nothing.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('restore refuses bodies it does not define', async () => {
  await withService(async (svc) => {
    const [v1] = await svc.pageWithHistory();
    const before = await svc.snapshot('handbook', 'onboarding');
    const id = v1.json.revision.id;
    const bodies = [{}, { revisionId: 7 }, { revisionId: [id] }, { revisionId: id, author: 'u-olga' }, { revisionId: id, zz_unknown_field: 1 }, '[]', '"x"'];
    for (const body of bodies) {
      const res = await svc.request('POST', '/spaces/handbook/pages/onboarding/restore', { key: svc.erik.key, body });
      assert.strictEqual(res.status, 400, `body ${JSON.stringify(body)} answered ${res.status}`);
    }
    await svc.settle();
    assert.deepStrictEqual(await svc.snapshot('handbook', 'onboarding'), before, 'a refused restore changed the page');
  });
});

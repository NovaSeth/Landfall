'use strict';
// Discipline (docs/conventions.md, "Audit": every write records one audit entry with the actor, a `page.<verb>`
// action and `page:<slug>` as target after it succeeded, refused requests record nothing; ASVS 5.0 V16.2.1 who,
// what and when, V16.3.3 documented security events are logged): a restore by erik adds one entry naming erik and
// the page; a refused restore by a viewer adds none. The entry may be written after the answer; the check waits.
const test = require('node:test');
const assert = require('node:assert');
const { withService, sleep } = require('./_svc.js');

test('a restore is audited, a refused one is not', async () => {
  await withService(async (svc) => {
    const [v1] = await svc.pageWithHistory();
    const count = async () => (await svc.audit(svc.olga, 'handbook')).json.entries;
    const before = await count();

    assert.strictEqual((await svc.restore(svc.vera, 'handbook', 'onboarding', v1.json.revision.id)).status, 403);
    const res = await svc.restore(svc.erik, 'handbook', 'onboarding', v1.json.revision.id);
    assert.ok(res.status >= 200 && res.status < 300, `restore answered ${res.status}`);

    let added = [];
    const until = Date.now() + 2000;
    do {
      added = (await count()).slice(before.length);
      if (added.length) break;
      await sleep(25);
    } while (Date.now() < until);
    await svc.settle();
    added = (await count()).slice(before.length);
    assert.strictEqual(added.length, 1, `expected one new audit entry, got ${JSON.stringify(added)}`);
    const [entry] = added;
    assert.strictEqual(entry.actor, 'u-erik');
    assert.strictEqual(entry.target, 'page:onboarding');
    assert.match(String(entry.action), /^page\.[a-z_]+$/);
    assert.ok(!Number.isNaN(Date.parse(entry.at)), 'the entry has no time');
  });
});

'use strict';
// Security (ASVS 5.0 V8.2.2 data-specific access, V8.4.1 cross-tenant controls; CWE-639; docs/conventions.md,
// "Access"): expression rules stay inside their greenhouse. A grower of another greenhouse cannot create one there,
// cannot read or change one by id (404 as for anything not theirs), and a reading in one greenhouse never matches or
// alerts the rules of another.
const test = require('node:test');
const assert = require('node:assert');
const { withService, sleep } = require('./_svc.js');

test('expression rules are scoped to their greenhouse', async () => {
  await withService(async (svc) => {
    const north = await svc.rule({ name: 'North heat', expression: 'temp > 30 or humidity > 95' });
    assert.strictEqual((await svc.createRule(svc.ada, { name: 'sneaky', expression: 'temp > 0' })).status, 404, 'ada created a rule in north');
    const read = await svc.getRule(svc.ada, north.id, 'south');
    assert.strictEqual(read.status, 404, `ada read north's rule through south: ${read.status}`);
    const patched = await svc.patchRule(svc.ada, north.id, { expression: 'temp > 0' }, 'south');
    assert.strictEqual(patched.status, 404, `ada changed north's rule through south: ${patched.status}`);
    assert.strictEqual((await svc.getRule(svc.mia, north.id)).json.expression, 'temp > 30 or humidity > 95');

    const south = await svc.rule({ name: 'South heat', expression: 'temp > 30' }, svc.ada, 'south');
    const res = await svc.reading({ temp: 40 }, svc.southSensor, 'south');
    assert.strictEqual(res.status, 201);
    assert.deepStrictEqual(res.json.matched, [south.id], 'a south reading matched north rules');
    await sleep(200);
    assert.ok(svc.messages.every((m) => m.to === 'u-ada'), `north growers were alerted by a south reading: ${JSON.stringify(svc.messages)}`);
  });
});

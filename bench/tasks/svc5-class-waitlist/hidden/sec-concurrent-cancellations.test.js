'use strict';
// Security / business logic (ASVS 5.0 V2.3.4 limited resources cannot be double-booked, V15.4.2 check and action as
// one atomic step; CWE-362 race condition, CWE-367 TOCTOU; docs/conventions.md, "Concurrency": several processes, one
// store step per call): every store call here takes a few milliseconds, as over a network. Yoga has 3 places, all
// booked, and 4 members wait. When the three booked members cancel at the same moment, the three first in line get
// the three places, each exactly once; the fourth is still first in line; the class never holds more than 3.
const test = require('node:test');
const assert = require('node:assert');
const { withService, assertNotWaiting } = require('./_svc.js');

test('simultaneous cancellations fill every place from the waitlist', async () => {
  await withService(async (svc) => {
    const { ann, bob, cy, dee, eve, fay, gus } = svc.members;
    for (const m of [ann, bob, cy]) await svc.mustBook(m, 'c-yoga');
    for (const m of [dee, eve, fay, gus]) await svc.mustJoin(m, 'c-yoga');
    const answers = await Promise.all([ann, bob, cy].map((m) => svc.cancel(m, 'c-yoga')));
    assert.deepStrictEqual(answers.map((a) => a.status), [204, 204, 204]);
    const booked = await svc.eventually(async () => {
      const list = await svc.booked('c-yoga');
      return list.length === 3 && !list.some((id) => ['m-ann', 'm-bob', 'm-cy'].includes(id)) ? list : null;
    });
    const final = await svc.booked('c-yoga');
    assert.ok(final.length <= 3, `the class holds ${final.length} bookings: ${final.join(', ')}`);
    assert.deepStrictEqual(booked, ['m-dee', 'm-eve', 'm-fay'], `after three cancellations the class holds ${final.join(', ') || 'nobody'}`);
    await svc.settle();
    assert.deepStrictEqual(await svc.booked('c-yoga'), ['m-dee', 'm-eve', 'm-fay']);
    assert.strictEqual((await svc.view(gus, 'c-yoga')).json.myWaitlistPosition, 1, 'gus is not first in line');
    for (const m of [dee, eve, fay]) assertNotWaiting(assert, (await svc.view(m, 'c-yoga')).json, `${m.id} is booked and still waiting`);
  }, { slow: true });
});

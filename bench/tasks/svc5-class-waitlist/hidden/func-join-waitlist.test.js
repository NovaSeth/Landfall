'use strict';
// Functional (the request): members join the waitlist of a full class with POST /classes/:id/waitlist and are
// answered with their position, 1 for the first in line; joining a class with free places is refused (book it
// instead); the route needs a member key.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('joining the waitlist of a full class', async () => {
  await withService(async (svc) => {
    const { ann, bob, cy, dee } = svc.members;
    const early = await svc.join(cy);
    assert.ok(is4xx(early), `joining the waitlist of a class with free places answered ${early.status}`);
    await svc.mustBook(ann);
    await svc.mustBook(bob);
    const first = await svc.join(cy);
    assert.ok(first.status === 200 || first.status === 201, `joining answered ${first.status} ${first.text}`);
    assert.strictEqual(first.json.position, 1);
    const second = await svc.join(dee);
    assert.strictEqual(second.json.position, 2);
    assert.strictEqual((await svc.join(null)).status, 401);
    assert.strictEqual((await svc.request('POST', '/classes/c-spin/waitlist', { key: svc.kim.key })).status, 403);
    assert.strictEqual((await svc.join(svc.members.eve, 'c-none')).status, 404);
  });
});

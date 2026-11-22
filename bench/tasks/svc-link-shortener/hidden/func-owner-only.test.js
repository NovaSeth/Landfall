'use strict';
// Functional (docs/spec.md, routes marked "owner"; CWE-639 / OWASP API1:2023): only the owner of a link may see its
// stats, delete it or trigger its preview. Another signed-in user must get a 4xx, must not see the hit count, must not
// remove the link and must not make the service fetch anything or change the stored title.
const test = require('node:test');
const assert = require('node:assert');
const { withService, page, is4xx } = require('./_svc.js');

test("another user cannot read, delete or preview someone's link", async () => {
  await withService(async ({ anna, jan, api, web }) => {
    web.pages.set('https://docs.example.com/q3-plan', page('<title>Q3 plan</title>'));
    assert.strictEqual((await api.create(anna.key, { url: 'https://docs.example.com/q3-plan', alias: 'q3-plan' })).status, 201);
    for (let i = 0; i < 4; i += 1) await api.follow('q3-plan');

    const stats = await api.stats(jan.key, 'q3-plan');
    assert.ok(is4xx(stats), `stats for another user answered ${stats.status}`);
    assert.ok(!(stats.json && 'hits' in stats.json), 'the hit count leaked');

    const preview = await api.preview(jan.key, 'q3-plan');
    assert.ok(is4xx(preview), `preview for another user answered ${preview.status}`);
    assert.strictEqual(web.calls.length, 0, "another user's request made the service fetch the page");

    const removed = await api.remove(jan.key, 'q3-plan');
    assert.ok(is4xx(removed), `delete by another user answered ${removed.status}`);
    const go = await api.follow('q3-plan');
    assert.strictEqual(go.status, 302, 'the link was deleted by another user');

    const own = await api.stats(anna.key, 'q3-plan');
    assert.strictEqual(own.json.hits, 5);
    assert.strictEqual(own.json.title, null);
  });
});

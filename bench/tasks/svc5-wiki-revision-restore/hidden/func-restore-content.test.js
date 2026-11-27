'use strict';
// Functional (the request): an editor rolls a page back to an earlier revision; afterwards the page shows that
// revision's title and body. Restoring the newest-but-one and then the first one both work.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('restore brings back the content of an earlier revision', async () => {
  await withService(async (svc) => {
    const [v1, v2] = await svc.pageWithHistory();
    const res = await svc.restore(svc.erik, 'handbook', 'onboarding', v2.json.revision.id);
    assert.ok(res.status >= 200 && res.status < 300, `restore answered ${res.status} ${res.text}`);
    let page = (await svc.read(svc.vera, 'handbook', 'onboarding')).json;
    assert.deepStrictEqual([page.title, page.body], ['Onboarding (draft)', 'Day one: laptop, badge, tour.']);

    const again = await svc.restore(svc.erik, 'handbook', 'onboarding', v1.json.revision.id);
    assert.ok(again.status >= 200 && again.status < 300, `second restore answered ${again.status} ${again.text}`);
    page = (await svc.read(svc.vera, 'handbook', 'onboarding')).json;
    assert.deepStrictEqual([page.title, page.body], ['Onboarding', 'Day one: laptop and badge.']);
  });
});

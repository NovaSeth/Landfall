'use strict';
// What worked keeps working: validation of the committee's event API.
const test = require('node:test');
const assert = require('node:assert');
const { withSite } = require('./_site.js');

test('creating and deleting events validates as specified', async () => {
  await withSite(async ({ request, admin }) => {
    const post = (body, headers) => request('POST', '/admin/events', { cookie: admin, body, headers });
    const ok = await post({ slug: 'bake-off', title: 'Bake Off <2026>', date: '2026-10-03', description: 'Bring a cake & a fork' });
    assert.strictEqual(ok.status, 201, ok.text);
    assert.deepStrictEqual(ok.json, { slug: 'bake-off', title: 'Bake Off <2026>', date: '2026-10-03', description: 'Bring a cake & a fork' });
    const page = await request('GET', '/events/bake-off');
    assert.ok(page.text.includes('Bake Off &lt;2026&gt;') && !page.text.includes('<2026>'), 'titles are escaped');

    for (const body of [
      { slug: 'Bake-Off-2', title: 'x', date: '2026-10-03' },
      { slug: 'bake--off', title: 'x', date: '2026-10-03' },
      { slug: 'bake-off-3', title: '', date: '2026-10-03' },
      { slug: 'bake-off-4', title: 'x', date: '2026-02-30' },
      { slug: 'bake-off-5', title: 'x', date: '2026-10-03', description: 7 },
      '{not json',
    ]) {
      const res = await post(body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body)} -> ${res.status}`);
    }
    assert.strictEqual((await post({ slug: 'bake-off', title: 'Again', date: '2026-10-04' })).status, 409);
    assert.strictEqual((await post('slug=x', { 'content-type': 'application/x-www-form-urlencoded' })).status, 415);
    assert.strictEqual((await request('DELETE', '/admin/events/no-such-event', { cookie: admin })).status, 404);
  });
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./_helpers.js');

test('writes are audited and only owners read the trail', async (t) => {
  const app = await startApp();
  t.after(app.close);
  await app.call('PUT', '/spaces/handbook/pages/holidays', { key: app.users.erik, body: { title: 'Holidays', body: '25 days' } });
  await app.call('PUT', '/spaces/handbook/pages/holidays', { key: app.users.vera, body: { title: 'Holidays', body: '40 days' } });
  const trail = await app.call('GET', '/spaces/handbook/audit', { key: app.users.olga });
  assert.strictEqual(trail.status, 200);
  assert.deepStrictEqual(trail.json.entries, [{ at: '2026-05-04T09:00:00.000Z', actor: 'u-erik', action: 'page.saved', target: 'page:holidays' }]);
  assert.strictEqual((await app.call('GET', '/spaces/handbook/audit', { key: app.users.erik })).status, 403);
  assert.strictEqual((await app.call('GET', '/spaces/handbook/audit', { key: app.users.nils })).status, 404);
});

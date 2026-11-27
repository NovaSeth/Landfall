'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./_helpers.js');

test('the timetable shows counts to everyone', async (t) => {
  const app = await startApp();
  t.after(app.close);
  await app.call('POST', '/classes/c-spin-mon/bookings', { key: app.accounts.ann });
  const list = await app.call('GET', '/classes');
  assert.strictEqual(list.status, 200);
  assert.deepStrictEqual(list.json.classes.map((c) => [c.id, c.booked, c.full]), [['c-spin-mon', 1, false]]);
  assert.ok(!JSON.stringify(list.json).includes('m-ann'));
  const mine = await app.call('GET', '/classes/c-spin-mon', { key: app.accounts.ann });
  assert.strictEqual(mine.json.myBooking, true);
});

test('only the instructor sees the roster', async (t) => {
  const app = await startApp();
  t.after(app.close);
  await app.call('POST', '/classes/c-spin-mon/bookings', { key: app.accounts.ann });
  const roster = await app.call('GET', '/classes/c-spin-mon/roster', { key: app.accounts.kim });
  assert.deepStrictEqual(roster.json.bookings.map((b) => [b.memberId, b.name]), [['m-ann', 'ANN']]);
  assert.strictEqual((await app.call('GET', '/classes/c-spin-mon/roster', { key: app.accounts.ann })).status, 403);
});

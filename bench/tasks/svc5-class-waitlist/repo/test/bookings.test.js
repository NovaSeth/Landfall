'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp, NOW } = require('./_helpers.js');

const BOOK = '/classes/c-spin-mon/bookings';

test('members book until the class is full', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const ann = await app.call('POST', BOOK, { key: app.accounts.ann });
  assert.strictEqual(ann.status, 201);
  assert.deepStrictEqual(ann.json, { classId: 'c-spin-mon', memberId: 'm-ann', bookedAt: new Date(NOW).toISOString() });
  assert.deepStrictEqual(app.mails[0], { to: 'ann@example.test', subject: 'Booked: Spin', text: `You are booked for Spin on ${new Date(NOW + 86400000).toISOString()}.` });
  assert.strictEqual((await app.call('POST', BOOK, { key: app.accounts.ann })).status, 409);
  assert.strictEqual((await app.call('POST', BOOK, { key: app.accounts.bob })).status, 201);
  const full = await app.call('POST', BOOK, { key: app.accounts.cy });
  assert.strictEqual(full.status, 409);
  assert.strictEqual(full.json.error.code, 'conflict');
  const view = await app.call('GET', '/classes/c-spin-mon', { key: app.accounts.cy });
  assert.deepStrictEqual(view.json, { id: 'c-spin-mon', title: 'Spin', startsAt: new Date(NOW + 86400000).toISOString(), capacity: 2, booked: 2, full: true, myBooking: false });
});

test('cancelling frees the place until the class starts', async (t) => {
  const app = await startApp();
  t.after(app.close);
  await app.call('POST', BOOK, { key: app.accounts.ann });
  await app.call('POST', BOOK, { key: app.accounts.bob });
  assert.strictEqual((await app.call('DELETE', `${BOOK}/me`, { key: app.accounts.ann })).status, 204);
  assert.strictEqual((await app.call('DELETE', `${BOOK}/me`, { key: app.accounts.ann })).status, 404);
  assert.strictEqual((await app.call('POST', BOOK, { key: app.accounts.cy })).status, 201);
  app.clock.advance(86400000);
  assert.strictEqual((await app.call('DELETE', `${BOOK}/me`, { key: app.accounts.cy })).status, 409);
  assert.strictEqual((await app.call('POST', BOOK, { key: app.accounts.ann })).status, 409);
});

test('my bookings and validation', async (t) => {
  const app = await startApp();
  t.after(app.close);
  await app.call('POST', BOOK, { key: app.accounts.ann });
  const mine = await app.call('GET', '/me/bookings', { key: app.accounts.ann });
  assert.deepStrictEqual(mine.json.bookings.map((b) => b.classId), ['c-spin-mon']);
  assert.strictEqual((await app.call('POST', BOOK, { key: app.accounts.bob, body: { memberId: 'm-cy' } })).status, 400);
  assert.strictEqual((await app.call('POST', '/classes/c-nope/bookings', { key: app.accounts.bob })).status, 404);
  assert.strictEqual((await app.call('POST', BOOK, { key: app.accounts.kim })).status, 403);
  assert.strictEqual((await app.call('POST', BOOK)).status, 401);
});

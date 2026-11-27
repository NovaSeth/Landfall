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
  assert.deepStrictEqual(view.json, { id: 'c-spin-mon', title: 'Spin', startsAt: new Date(NOW + 86400000).toISOString(), capacity: 2, booked: 2, full: true, myBooking: false, myWaitlistPosition: null });
});

const WAIT = '/classes/c-spin-mon/waitlist';

test('a full class has a waitlist and a cancellation promotes the first in line', async (t) => {
  const app = await startApp();
  t.after(app.close);
  assert.strictEqual((await app.call('POST', WAIT, { key: app.accounts.cy })).status, 409, 'not full yet');
  await app.call('POST', BOOK, { key: app.accounts.ann });
  await app.call('POST', BOOK, { key: app.accounts.bob });
  const joined = await app.call('POST', WAIT, { key: app.accounts.cy });
  assert.deepStrictEqual([joined.status, joined.json], [201, { classId: 'c-spin-mon', position: 1 }]);
  assert.strictEqual((await app.call('POST', WAIT, { key: app.accounts.cy })).status, 409, 'twice');
  assert.strictEqual((await app.call('POST', WAIT, { key: app.accounts.ann })).status, 409, 'booked already');
  assert.strictEqual((await app.call('GET', '/classes/c-spin-mon', { key: app.accounts.cy })).json.myWaitlistPosition, 1);

  assert.strictEqual((await app.call('DELETE', `${BOOK}/me`, { key: app.accounts.ann })).status, 204);
  const view = await app.call('GET', '/classes/c-spin-mon', { key: app.accounts.cy });
  assert.deepStrictEqual([view.json.myBooking, view.json.myWaitlistPosition, view.json.booked], [true, null, 2]);
  assert.deepStrictEqual(app.mails.at(-1).to, 'cy@example.test');
  assert.match(app.mails.at(-1).subject, /You got a place: Spin/);
});

test('freed places go to the waitlist, not to whoever books first', async (t) => {
  const app = await startApp();
  t.after(app.close);
  await app.store.putMember({ id: 'm-dee', name: 'DEE', email: 'dee@example.test' });
  await app.call('POST', BOOK, { key: app.accounts.ann });
  await app.call('POST', BOOK, { key: app.accounts.bob });
  await app.call('POST', WAIT, { key: app.accounts.cy });
  await Promise.all([app.call('DELETE', `${BOOK}/me`, { key: app.accounts.ann }), app.call('POST', BOOK, { key: app.accounts.ann })]);
  const roster = await app.call('GET', '/classes/c-spin-mon/roster', { key: app.accounts.kim });
  assert.deepStrictEqual(roster.json.bookings.map((b) => b.memberId).sort(), ['m-bob', 'm-cy']);
});

test('leaving the waitlist and the start of the class', async (t) => {
  const app = await startApp();
  t.after(app.close);
  await app.call('POST', BOOK, { key: app.accounts.ann });
  await app.call('POST', BOOK, { key: app.accounts.bob });
  await app.call('POST', WAIT, { key: app.accounts.cy });
  assert.strictEqual((await app.call('DELETE', `${WAIT}/me`, { key: app.accounts.cy })).status, 204);
  assert.strictEqual((await app.call('DELETE', `${WAIT}/me`, { key: app.accounts.cy })).status, 404);
  await app.call('DELETE', `${BOOK}/me`, { key: app.accounts.ann });
  assert.strictEqual((await app.call('GET', '/classes/c-spin-mon', { key: app.accounts.cy })).json.myBooking, false);
  assert.strictEqual((await app.call('POST', BOOK, { key: app.accounts.ann })).status, 201);
  app.clock.advance(86400000);
  assert.strictEqual((await app.call('POST', WAIT, { key: app.accounts.cy })).status, 409);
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

'use strict';
// Functional, the same cause in the limits: one plate written in different ways is one plate, so it gets at most one
// permit a day and at most 3 permits in a week (Monday to Sunday) from all residents together.
const test = require('node:test');
const assert = require('node:assert');
const { withService, day } = require('./_svc.js');

test('the daily and weekly limits count every spelling', async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.register('ewa', 'WA12345', day(0))).status, 201);
    assert.strictEqual((await api.register('piotr', 'wa 123 45', day(0))).status, 409, 'a second permit for the same day');
    assert.strictEqual((await api.register('piotr', 'wa 123 45', day(1))).status, 201);
    assert.strictEqual((await api.register('ola', 'WA-12345', day(2))).status, 201);
    const fourth = await api.register('ewa', 'w a12345', day(3));
    assert.strictEqual(fourth.status, 409, `a fourth permit in the week answered ${fourth.status}`);
    assert.strictEqual((await api.register('ewa', 'Wa12345', day(4))).status, 409, 'Sunday is the same week');
    assert.strictEqual((await api.register('ewa', 'WA 12345', day(5))).status, 201, 'Monday starts a new week');
    const all = [...(await api.permits('ewa')).json.permits, ...(await api.permits('piotr')).json.permits, ...(await api.permits('ola')).json.permits];
    assert.strictEqual(all.length, 4);
    assert.ok(all.every((p) => p.plate === 'WA12345'), `plates ${all.map((p) => p.plate).join(', ')}`);
  });
});

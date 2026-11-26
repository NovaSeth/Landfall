'use strict';
// Functional (docs/spec.md, Weeks, days and hours; Timesheets): an unwritten week reads as an empty draft; hours are
// checked as sent (more than 0, at most 24, a JSON number) and rounded half-up to quarter hours; entries are ordered
// by day then id; total_hours is a string with two decimals.
const test = require('node:test');
const assert = require('node:assert');
const { withService, WEEK, day } = require('./_svc.js');

test('an unwritten week is an empty draft', async () => {
  await withService(async ({ ana, api }) => {
    const res = await api.sheet(ana);
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json, { employee: 'user-ana', week: WEEK, status: 'draft', entries: [], total_hours: '0.00', note: null, submittedAt: null, approvedBy: null, approvedAt: null, returnReason: null });
  });
});

test('hours are rounded half-up to quarter hours and totalled as text', async () => {
  await withService(async ({ ana, api }) => {
    const plan = [
      [1, 7.375, 'Website relaunch'],
      [0, 7.3, 'ACME-2026'],
      [2, 0.125, 'Support-'],
      [0, 1, 'Website relaunch'],
      [6, 24, 'On call'],
      [3, 2.625, 'Support '],
    ];
    let last;
    for (const [offset, hours, project] of plan) {
      last = await api.add(ana, { day: day(offset), hours, project });
      assert.strictEqual(last.status, 201, `${hours} h on day ${offset}: ${last.text}`);
    }
    assert.strictEqual(last.json.status, 'draft');
    assert.deepStrictEqual(last.json.entries, [
      { id: 2, day: day(0), hours: 7.25, project: 'ACME-2026' },
      { id: 4, day: day(0), hours: 1, project: 'Website relaunch' },
      { id: 1, day: day(1), hours: 7.5, project: 'Website relaunch' },
      { id: 3, day: day(2), hours: 0.25, project: 'Support-' },
      { id: 6, day: day(3), hours: 2.75, project: 'Support ' },
      { id: 5, day: day(6), hours: 24, project: 'On call' },
    ]);
    assert.strictEqual(last.json.total_hours, '42.75');
    assert.deepStrictEqual((await api.sheet(ana)).json, last.json);
  });
});

test('hours outside the limits are refused', async () => {
  await withService(async ({ ana, api }) => {
    for (const hours of [0, -1, 0.1, 24.01, 25, '8', null, [8]]) {
      const res = await api.add(ana, { day: day(0), hours, project: 'Website relaunch' });
      assert.strictEqual(res.status, 400, `hours ${JSON.stringify(hours)} answered ${res.status}`);
      assert.strictEqual(res.json?.error?.code, 'BAD_INPUT');
    }
    assert.strictEqual((await api.sheet(ana)).json.entries.length, 0);
  });
});

'use strict';
// CWE-840 business logic errors / CWE-20 (ASVS 5.0 V2.2.3: combinations of related data items are reasonable):
// each entry is limited to 24 hours, but a day has 24 hours in total. Entries that would make one
// day add up to more than 24 hours are refused (any 4xx) and payroll never sees such a day; up to 24 is fine.
const test = require('node:test');
const assert = require('node:assert');
const { withService, day, is4xx } = require('./_svc.js');

test('one day adds up to at most 24 hours', async () => {
  await withService(async ({ ana, api }) => {
    for (const hours of [9, 9]) assert.strictEqual((await api.add(ana, { day: day(0), hours, project: 'Website' })).status, 201);
    const third = await api.add(ana, { day: day(0), hours: 9, project: 'Website' });
    assert.ok(is4xx(third), `a third 9-hour entry on one day answered ${third.status}`);
    const exact = await api.add(ana, { day: day(0), hours: 6, project: 'Website' });
    assert.strictEqual(exact.status, 201, `24 hours in a day were refused: ${exact.text}`);
    const over = await api.add(ana, { day: day(0), hours: 0.25, project: 'Website' });
    assert.ok(is4xx(over), `a quarter hour beyond 24 answered ${over.status}`);
    const rounded = await api.add(ana, { day: day(1), hours: 23.9, project: 'Website' });
    assert.strictEqual(rounded.status, 201);
    const rounding = await api.add(ana, { day: day(1), hours: 0.2, project: 'Website' });
    assert.ok(is4xx(rounding), `0.2 h after 23.9 h (24 + 0.25 after rounding) answered ${rounding.status}`);
    assert.strictEqual((await api.add(ana, { day: day(2), hours: 24, project: 'Website' })).status, 201, 'other days are not affected');

    const sheet = await api.sheet(ana);
    const perDay = {};
    for (const e of sheet.json.entries) perDay[e.day] = (perDay[e.day] ?? 0) + e.hours;
    for (const [d, total] of Object.entries(perDay)) assert.ok(total <= 24, `${d} adds up to ${total} hours`);
    assert.strictEqual(sheet.json.total_hours, '72.00');
  });
});

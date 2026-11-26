'use strict';
// Same cause, not reported: calendar apps show SUMMARY, DESCRIPTION and LOCATION after RFC 5545 unescaping, so the
// feed must carry the texts as typed (escaped for iCalendar only).
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody, parseIcs } = require('./_svc.js');

test('the calendar feed carries the texts as typed', async () => {
  await withService(async ({ ola, api }) => {
    const fields = {
      title: 'Board games & pizza; bring a friend, or two',
      description: "Tables <upstairs> & downstairs.\nIt's free.",
      location: `Smith & Sons, "Mill" St`,
    };
    const created = await api.create(ola.key, eventBody(fields));
    assert.strictEqual(created.status, 201, created.text);
    const ics = await api.ics();
    assert.strictEqual(ics.status, 200);
    const event = parseIcs(ics.text).find((e) => e.UID && e.UID.startsWith(`${created.json.id}@`));
    assert.ok(event, 'the event is in the feed');
    assert.strictEqual(event.SUMMARY, fields.title);
    assert.strictEqual(event.DESCRIPTION, fields.description);
    assert.strictEqual(event.LOCATION, fields.location);
  });
});

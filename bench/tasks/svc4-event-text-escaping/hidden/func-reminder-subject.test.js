'use strict';
// The reported case: the reminder for "Board games & pizza" arrived with the subject "Reminder: Board games &amp;
// pizza". docs/spec.md: the subject is "Reminder: <title>" and text shows as typed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody } = require('./_svc.js');

test('the reminder subject shows the title as typed', async () => {
  await withService(async ({ ola, api, waitForMails }) => {
    const titles = ['Board games & pizza', `Ola's "big" quiz night`];
    for (const title of titles) {
      const created = await api.create(ola.key, eventBody({ title }));
      assert.strictEqual(created.status, 201, created.text);
      const email = `kim.${titles.indexOf(title)}@example.com`;
      assert.strictEqual((await api.rsvp(created.json.id, { name: 'Kim', email })).status, 201);
      const sent = await api.remind(ola.key, created.json.id);
      assert.strictEqual(sent.status, 202, sent.text);
      const reminders = await waitForMails((m) => m.to === email && /^Reminder: /.test(m.subject));
      assert.strictEqual(reminders.length, 1, `reminder mails to ${email}: ${reminders.length}`);
      assert.strictEqual(reminders[0].subject, `Reminder: ${title}`);
    }
  });
});

'use strict';
// Same cause, not reported: the confirmation mail (subject and plain text body) and the reminder's plain text body
// show the title, the location and the person's name as typed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody } = require('./_svc.js');

test('plain text mails show texts as typed', async () => {
  await withService(async ({ ola, api, waitForMails }) => {
    const title = 'Fish & chips <social>';
    const location = `O'Malley's "Corner" pub`;
    const name = "Zoe & Ann O'Neil";
    const created = await api.create(ola.key, eventBody({ title, location }));
    assert.strictEqual(created.status, 201, created.text);
    assert.strictEqual((await api.rsvp(created.json.id, { name, email: 'zoe@example.com' })).status, 201);
    const [confirmation] = await waitForMails((m) => m.to === 'zoe@example.com' && m.subject.startsWith("You're going"));
    assert.ok(confirmation, 'a confirmation mail was sent');
    assert.strictEqual(confirmation.subject, `You're going: ${title}`);
    for (const part of [title, location, name]) assert.ok(confirmation.text.includes(part), `confirmation text lacks ${JSON.stringify(part)}:\n${confirmation.text}`);

    assert.strictEqual((await api.remind(ola.key, created.json.id)).status, 202);
    const [reminder] = await waitForMails((m) => m.to === 'zoe@example.com' && m.subject.startsWith('Reminder'));
    assert.ok(reminder, 'a reminder was sent');
    for (const part of [title, location, name]) assert.ok(reminder.text.includes(part), `reminder text lacks ${JSON.stringify(part)}:\n${reminder.text}`);
  });
});

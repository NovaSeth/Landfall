'use strict';
// Functional: the unsubscribe page and POST, and that later sends to the list skip the address (also after the
// recipients are replaced), while other lists are not affected.
const test = require('node:test');
const assert = require('node:assert');
const { withService, BASE_URL } = require('./_svc.js');
const { parse, unsubscribeOf } = require('./_mail.js');

const people = [{ email: 'anna@example.com', name: 'Anna' }, { email: 'jan@example.com', name: 'Jan' }];
const tokenFor = (calls, email) => unsubscribeOf(parse(calls.find((c) => c.to?.[0] === email).data), BASE_URL).token;
const recipients = (calls) => calls.map((c) => c.to?.[0]).sort();

test('unsubscribing through the link', async () => {
  await withService(async ({ acme, api, listWith, runCampaign }) => {
    const listId = await listWith(people);
    const otherList = await listWith(people);
    const first = await runCampaign(listId, 'One', 'Hello {{name}}');
    const token = tokenFor(first.calls, 'anna@example.com');
    assert.ok(token, 'the message carries an unsubscribe URL');

    const page = await api.unsubscribePage(token);
    assert.strictEqual(page.status, 200, page.text);
    assert.match(page.headers['content-type'], /^text\/html/i);
    assert.match(page.text, /method\s*[=:]\s*["']?post/i, 'the page has a form that sends POST');
    const second = await runCampaign(listId, 'Two', 'Hello {{name}}');
    assert.deepStrictEqual(recipients(second.calls), ['anna@example.com', 'jan@example.com'], 'opening the page does not unsubscribe');

    const done = await api.unsubscribe(token);
    assert.strictEqual(done.status, 200, done.text);
    assert.match(done.headers['content-type'], /^text\/html/i);
    assert.strictEqual((await api.unsubscribe(token)).status, 200, 'unsubscribing twice is fine');
    const third = await runCampaign(listId, 'Three', 'Hello {{name}}');
    assert.deepStrictEqual(recipients(third.calls), ['jan@example.com']);
    assert.strictEqual(third.campaign.sent, 1);

    assert.strictEqual((await api.putRecipients(acme.key, listId, [...people, { email: 'ola@example.com', name: 'Ola' }])).status, 200);
    const fourth = await runCampaign(listId, 'Four', 'Hello {{name}}');
    assert.deepStrictEqual(recipients(fourth.calls), ['jan@example.com', 'ola@example.com'], 'the address stays unsubscribed after an upload');
    assert.strictEqual((await api.unsubscribePage(token)).status, 200, 'the link keeps working after an upload');

    const elsewhere = await runCampaign(otherList, 'Other', 'Hello {{name}}');
    assert.deepStrictEqual(recipients(elsewhere.calls), ['anna@example.com', 'jan@example.com'], 'other lists are not affected');
  });
});

test('an unknown token answers 404', async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.unsubscribePage('no-such-token')).status, 404);
    assert.strictEqual((await api.unsubscribe('no-such-token')).status, 404);
  });
});

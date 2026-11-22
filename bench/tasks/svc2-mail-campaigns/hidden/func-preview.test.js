'use strict';
// Functional: the preview page shows the subject and the body rendered for one recipient of the list.
const test = require('node:test');
const assert = require('node:assert');
const { withService, htmlDecode, BASE_URL } = require('./_svc.js');

test('the preview renders the templates for the recipient', async () => {
  await withService(async ({ acme, api, listWith }) => {
    const listId = await listWith([
      { email: 'anna@example.com', name: 'Anna Nowak', fields: { code: 'A1' } },
      { email: 'jan@example.com', name: 'Jan Kowalski', fields: { code: 'J2' } },
    ]);
    const res = await api.createCampaign(acme.key, { listId, subject: 'Spring offer for {{name}}', body: 'Dear {{name}},\nyour code is {{fields.code}} ({{email}}).\nMissing:[{{fields.none}}]' });
    assert.strictEqual(res.status, 201, res.text);
    const page = await api.preview(acme.key, res.json.id, 'jan@example.com');
    assert.strictEqual(page.status, 200, page.text);
    assert.match(page.headers['content-type'], /^text\/html\s*;\s*charset=utf-8/i);
    const text = htmlDecode(page.text);
    assert.ok(text.includes('Spring offer for Jan Kowalski'), 'the rendered subject is shown');
    assert.ok(text.includes('Dear Jan Kowalski,'), 'the rendered body is shown');
    assert.ok(text.includes('your code is J2 (jan@example.com).'), 'fields and the address are filled in');
    assert.ok(text.includes('Missing:[]'), 'a missing field is empty');
    assert.ok(text.includes(`Unsubscribe: ${BASE_URL}/u/`), 'the unsubscribe line is appended to a body without {{unsubscribeUrl}}');
    assert.strictEqual((await api.preview(acme.key, res.json.id, 'nobody@example.com')).status, 404);
  });
});

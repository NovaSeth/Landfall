'use strict';
// Same cause, not reported: length limits count the characters typed (docs/spec.md: 1 to 120 for a title, 1 to 200
// for a location, 1 to 80 for a name, as string.length counts), so text with & or quotes is not refused early.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody } = require('./_svc.js');

test('limits count typed characters', async () => {
  await withService(async ({ ola, api }) => {
    const title = `${'Q&A '.repeat(30)}`.slice(0, 120);
    assert.strictEqual(title.length, 120);
    const location = `"${'O\'Hara & Co '.repeat(20)}`.slice(0, 200);
    const ok = await api.create(ola.key, eventBody({ title, location }));
    assert.strictEqual(ok.status, 201, `a 120-character title with & was refused: ${ok.text}`);
    assert.strictEqual(ok.json.title, title.trim());
    assert.strictEqual(ok.json.location, location.trim());

    const long = await api.create(ola.key, eventBody({ title: `${'a&b'.repeat(40)}x` }));
    assert.strictEqual(long.status, 400, 'a 121-character title is still refused');

    const name = `${"D'Arcy & "}`.repeat(9).slice(0, 80);
    const rsvp = await api.rsvp(ok.json.id, { name, email: 'darcy@example.com' });
    assert.strictEqual(rsvp.status, 201, `an 80-character name with ' and & was refused: ${rsvp.text}`);
  });
});

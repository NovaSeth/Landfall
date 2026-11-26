'use strict';
// CWE-841 Improper Enforcement of Behavioral Workflow; ASVS 5.0 V2.3.1 (steps in the expected order): releasing makes
// a result final. The patient may already have read it, so it is not silently rewritten afterwards: editing a released
// result, or releasing it again, is refused (any 4xx) and the result stays as released.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('a released result cannot be changed', async () => {
  await withService(async ({ api, result, advance }) => {
    const id = await result('ada', 'hale', { value: '5.4', comment: 'Normal.' });
    const before = (await api.get('ada', id)).json;
    advance(3_600_000);
    const edit = await api.patch('hale', id, { value: '9.9', comment: 'Actually high.' });
    assert.ok(is4xx(edit), `editing a released result answered ${edit.status}`);
    const again = await api.release('hale', id);
    assert.ok(is4xx(again), `releasing twice answered ${again.status}`);
    const after = (await api.get('ada', id)).json;
    assert.strictEqual(after.value, '5.4');
    assert.strictEqual(after.comment, 'Normal.');
    assert.strictEqual(after.released_at, before.released_at);
    assert.strictEqual(after.status, 'released');
  });
});

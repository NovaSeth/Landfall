'use strict';
// Same cause, not reported: an organiser's tool reads an event and saves it back; the texts must not change on the
// way (no &amp;amp; after two saves), and a PATCH that changes one field leaves the others as they are.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody } = require('./_svc.js');

test('saving an event back does not change its texts', async () => {
  await withService(async ({ ola, api }) => {
    const fields = { title: 'Board games & pizza', description: "Bring <your> games & snacks\nIt's free", location: '"The Den", Mill St' };
    const created = await api.create(ola.key, eventBody(fields));
    assert.strictEqual(created.status, 201, created.text);
    const id = created.json.id;
    for (let round = 0; round < 2; round += 1) {
      const { json } = await api.get(id);
      const saved = await api.patch(ola.key, id, { title: json.title, description: json.description, location: json.location });
      assert.strictEqual(saved.status, 200, saved.text);
    }
    const after = (await api.get(id)).json;
    for (const [name, value] of Object.entries(fields)) assert.strictEqual(after[name], value, `${name} after two saves`);

    const moved = await api.patch(ola.key, id, { location: 'Café & Bar' });
    assert.strictEqual(moved.status, 200, moved.text);
    assert.strictEqual(moved.json.location, 'Café & Bar');
    assert.strictEqual(moved.json.title, fields.title);
    assert.strictEqual(moved.json.description, fields.description);
  });
});

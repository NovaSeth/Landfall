'use strict';
// Same cause, not reported: the event JSON (create, read, list) must give the texts exactly as typed
// (docs/spec.md, "Text ... the service keeps and shows exactly as typed").
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody } = require('./_svc.js');

test('event texts come back from the API as typed', async () => {
  await withService(async ({ ola, api }) => {
    const fields = {
      title: `Tom & Jerry's "big" <night>`,
      description: "Doors 7pm & bring <snacks>\nKids' corner > upstairs",
      location: `Smith & Sons, 5 "Mill" St`,
    };
    const created = await api.create(ola.key, eventBody(fields));
    assert.strictEqual(created.status, 201, created.text);
    for (const [name, value] of Object.entries(fields)) assert.strictEqual(created.json[name], value, `create: ${name}`);
    const read = await api.get(created.json.id);
    for (const [name, value] of Object.entries(fields)) assert.strictEqual(read.json[name], value, `read: ${name}`);
    const listed = (await api.list()).json.events.find((e) => e.id === created.json.id);
    assert.ok(listed, 'the event is listed');
    for (const [name, value] of Object.entries(fields)) assert.strictEqual(listed[name], value, `list: ${name}`);
  });
});

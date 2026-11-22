'use strict';
// Functional: only one sync runs at a time. While one waits for the tracker, another POST /sync answers 409 and the
// read routes keep answering; once it has finished, a new sync can start (docs/spec.md, "POST /sync").
const test = require('node:test');
const assert = require('node:assert');
const { withService, issue, reply, tick } = require('./_svc.js');

test('a second sync while one runs answers 409', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let held = true;
  await withService(async ({ api, remote }) => {
    const first = api.sync();
    for (let i = 0; i < 600 && remote.calls.length === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    await tick();
    assert.strictEqual(remote.calls.length, 1, 'the first sync has asked the tracker');

    const second = await api.sync();
    assert.strictEqual(second.status, 409, `a sync while one runs: ${second.status} ${second.text}`);
    assert.strictEqual(typeof second.json?.error, 'string');
    assert.strictEqual((await api.health()).status, 200);
    assert.strictEqual((await api.issues()).status, 200);
    assert.strictEqual(remote.calls.length, 1, 'the refused sync made no request');

    release();
    const done = await first;
    assert.strictEqual(done.status, 200, done.text);
    assert.strictEqual(done.json.created, 1);

    held = false;
    const again = await api.sync();
    assert.strictEqual(again.status, 200, `a sync after the first finished: ${again.status} ${again.text}`);
  }, {
    handler: async () => {
      if (held) await gate;
      return reply([issue(1)]);
    },
  });
});

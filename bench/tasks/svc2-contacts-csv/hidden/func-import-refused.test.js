'use strict';
// Functional (docs/spec.md, POST /contacts/import): a body that is not text/csv answers 415, a body over 8 MiB 413,
// an empty body or a header without an email column 400; nothing is imported in any of these cases.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('files that cannot be imported are refused', async () => {
  await withService(async ({ anna, api }) => {
    const json = await api.importCsv(anna.key, 'email\nanna@example.com\n', { type: 'application/json' });
    assert.strictEqual(json.status, 415, `application/json answered ${json.status}`);
    const none = await api.req('POST', '/contacts/import', { key: anna.key, body: 'email\nanna@example.com\n' });
    assert.strictEqual(none.status, 415, `no content type answered ${none.status}`);

    const empty = await api.importCsv(anna.key, '');
    assert.strictEqual(empty.status, 400, `an empty body answered ${empty.status}`);
    const noEmail = await api.importCsv(anna.key, 'name,company\nAnna,Acme\n');
    assert.strictEqual(noEmail.status, 400, `a header without email answered ${noEmail.status}`);

    const row = 'big@example.com,Big Name,Big Company\n';
    const big = `email,name,company\n${row.repeat(Math.ceil((8 * 1024 * 1024) / row.length) + 10)}`;
    // A service may answer 413 before reading the body and close the connection; a client still sending then sees
    // the connection closed instead of the 413 (a TCP race), which is accepted as long as the service keeps serving.
    const tooBig = await api.importCsv(anna.key, big, { timeoutMs: 30_000 });
    assert.ok(tooBig.status === 413 || tooBig.reset, `a body over 8 MiB answered ${tooBig.status}`);
    assert.strictEqual((await api.req('GET', '/health')).status, 200, 'the service stopped answering after a large body');

    const list = await api.list(anna.key);
    assert.strictEqual(list.json.total, 0, 'a refused file imported contacts');
  });
});

'use strict';
// What worked must keep working (docs/spec.md): upload validation and limits, the default media type, listing,
// owners only, plain ASCII names, the 415 for other previews, and the health route.
const test = require('node:test');
const assert = require('node:assert');
const { withService, savedAs, NOW } = require('./_svc.js');

test('uploads, listing and access answer as specified', async () => {
  await withService(async ({ api, other, req, project, file }) => {
    const projectId = await project('Spring campaign');
    assert.strictEqual((await api.project('')).status, 400);
    assert.strictEqual((await api.project('bad\nname')).status, 400);
    assert.strictEqual((await api.uploadRaw(projectId, {})).status, 400, 'missing X-Filename');
    assert.strictEqual((await api.uploadRaw(projectId, { 'x-filename': '%E0%A4%A' })).status, 400, 'broken percent-encoding');
    assert.strictEqual((await api.upload(projectId, 'tab\there.txt')).status, 400, 'control character');
    assert.strictEqual((await api.upload(projectId, 'x'.repeat(256))).status, 400, '256 characters');
    assert.strictEqual((await api.upload(projectId, 'big.bin', Buffer.alloc(5 * 1024 * 1024 + 1))).status, 413);

    const plain = await file(projectId, 'notes.txt', 'hello', 'text/plain');
    const long = await file(projectId, `${'y'.repeat(251)}.txt`, 'long');
    const list = await api.files(projectId);
    assert.deepStrictEqual(list.json.files.map((f) => [f.name, f.type, f.size]), [['notes.txt', 'text/plain', 5], [`${'y'.repeat(251)}.txt`, 'application/octet-stream', 4]]);
    assert.strictEqual(list.json.files[0].createdAt, new Date(NOW).toISOString());

    const res = await api.download(plain);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.text, 'hello');
    assert.match(res.headers['content-type'], /^text\/plain/);
    assert.deepStrictEqual([savedAs(res).type, savedAs(res).name], ['attachment', 'notes.txt']);
    assert.strictEqual(savedAs(await api.download(long)).name, `${'y'.repeat(251)}.txt`);
    assert.strictEqual((await api.preview(plain)).status, 415);

    assert.strictEqual((await other.download(plain)).status, 404);
    assert.strictEqual((await other.files(projectId)).status, 404);
    assert.strictEqual((await other.exportJson(projectId)).status, 404);
    assert.strictEqual((await req('GET', `/files/${plain}/download`)).status, 401);
    assert.strictEqual((await req('GET', '/health')).json.ok, true);
  });
});

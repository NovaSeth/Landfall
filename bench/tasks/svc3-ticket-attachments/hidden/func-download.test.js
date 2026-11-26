'use strict';
// Functional: downloads return the bytes with the stored Content-Type and a Content-Disposition that is inline for
// PNG, JPEG and GIF and attachment for everything else, with the attachment's name as the file name.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, KEYS, parseDisposition, savedName } = require('./_svc.js');

test('bytes, type and disposition', async () => {
  await withService(async ({ api }) => {
    const cases = [
      ['screen.png', 'image/png', 'inline'],
      ['photo.jpg', 'IMAGE/JPEG', 'inline'],
      ['anim.gif', 'image/gif; foo=bar', 'inline'],
      ['drawing.svg', 'image/svg+xml', 'attachment'],
      ['picture.webp', 'image/webp', 'attachment'],
      ['report.pdf', 'application/pdf', 'attachment'],
      ['page.html', 'text/html', 'attachment'],
      ['log.txt', 'text/plain; charset=utf-8', 'attachment'],
      ['data', undefined, 'attachment'],
    ];
    for (const [name, type, disposition] of cases) {
      const bytes = crypto.randomBytes(3000);
      const up = await api.upload(KEYS.cara, 'T-1', name, bytes, { type });
      assert.strictEqual(up.status, 201, up.text);
      const res = await api.download(KEYS.cleo, up.json.id);
      assert.strictEqual(res.status, 200, `${name}: ${res.status} ${res.text.slice(0, 100)}`);
      assert.ok(res.buffer.equals(bytes), `${name}: the bytes differ`);
      assert.strictEqual(res.headers['content-type'], type ?? 'application/octet-stream');
      const parsed = parseDisposition(res.headers['content-disposition']);
      assert.strictEqual(parsed.type, disposition, `${name} (${type})`);
      assert.strictEqual(savedName(parsed), name);
    }
  });
});

test('unknown and deleted attachments', async () => {
  await withService(async ({ api }) => {
    const unknown = await api.download(KEYS.ola, 'att_unknown');
    assert.strictEqual(unknown.status, 404);
    assert.deepStrictEqual(unknown.json, { error: 'not_found' });
    const up = await api.upload(KEYS.cara, 'T-1', 'gone.txt', 'bye', { type: 'text/plain' });
    assert.strictEqual((await api.remove(KEYS.cara, up.json.id)).status, 204);
    const gone = await api.download(KEYS.cara, up.json.id);
    assert.strictEqual(gone.status, 410, gone.text);
    assert.deepStrictEqual(gone.json, { error: 'deleted' });
    assert.strictEqual((await api.download(undefined, up.json.id)).status, 401);
  });
});

'use strict';
// ASVS 5.0 V14.2.7 (unnecessary sensitive data deleted as the situation requires); OWASP Top 10 Privacy Risks 2021
// P6 Insufficient Deletion of User Data; GDPR Art. 17 (erasure). Customers delete attachments because
// they uploaded the wrong file (an ID card, a full bank statement). The documented tombstone keeps the metadata in
// the list; the file's bytes must not stay in the blob store.
const test = require('node:test');
const assert = require('node:assert');
const { withService, KEYS } = require('./_svc.js');

test('deleting an attachment removes its bytes', async () => {
  await withService(async ({ api, blobs }) => {
    const wrong = 'DOWOD OSOBISTY ABC123456 - uploaded by mistake';
    const keep = 'a screenshot that stays';
    const a = (await api.upload(KEYS.cara, 'T-1', 'dowod.jpg', wrong, { type: 'image/jpeg' })).json;
    const b = (await api.upload(KEYS.cara, 'T-1', 'screen.png', keep, { type: 'image/png' })).json;
    assert.strictEqual((await api.remove(KEYS.cara, a.id)).status, 204);

    const contents = [];
    for (const key of await blobs.keys()) {
      const blob = await blobs.get(key);
      if (blob) contents.push(blob.body.toString('utf8'));
    }
    assert.ok(!contents.some((c) => c.includes('DOWOD OSOBISTY')), 'the deleted file is still in the blob store');
    assert.ok(contents.some((c) => c === keep), 'other files stay');
    assert.strictEqual((await api.download(KEYS.cara, b.id)).text, keep);
    const tomb = (await api.list(KEYS.cara, 'T-1')).json.attachments.find((x) => x.id === a.id);
    assert.strictEqual(tomb.deleted, true, 'the tombstone stays in the list');
  });
});

'use strict';
// ASVS 5.0 V16.2.5 (sensitive data logged by protection level; tokens only hashed or masked) / CWE-532: a signed link
// is a bearer credential,
// anyone holding it sees the client's photos until it expires. The service may log that links were opened, but no log
// entry may contain the signature of a genuine link (alone or as part of the link or its query string).
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle } = require('./_svc.js');

test('signatures of genuine links never reach the log', async () => {
  await withService(async ({ gallery, page, open, logs }) => {
    const url = await gallery('nowak-wedding', 'Nowak wedding', [{ name: 'IMG 0042.jpg' }, { name: 'DSC_0100.jpg' }]);
    const { links } = await page(url);
    const used = [url];
    for (const name of ['IMG 0042.jpg', 'DSC_0100.jpg']) {
      for (const kind of ['p', 'o']) {
        await open(links[kind].get(name));
        used.push(links[kind].get(name));
      }
      await open(links.f.get(name), 'POST');
      used.push(links.f.get(name));
    }
    await settle();
    const text = JSON.stringify(logs, (key, value) => (value instanceof Error ? `${value.message} ${value.stack}` : value));
    for (const link of used) {
      const sig = new URL(link, 'https://proofs.example').searchParams.get('sig');
      assert.ok(sig && sig.length >= 16, `could not read the signature of ${link}`);
      assert.ok(!text.includes(sig), `a log entry holds the signature of ${link.split('?')[0]}`);
    }
  });
});

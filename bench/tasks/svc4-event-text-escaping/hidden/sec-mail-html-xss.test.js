'use strict';
// CWE-79 / CWE-80 in HTML mail: the confirmation and reminder html bodies are documents too. The title, the location
// and the name a stranger typed into the public RSVP form are encoded there, so a mail client shows them as text.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody, marker, parseHtml, injected } = require('./_svc.js');

test('html mails show typed markup as text', async () => {
  await withService(async ({ ola, api, waitForMails }) => {
    const m = marker();
    const title = `Quiz <img src=x onerror=alert('${m}')> night`;
    const location = `<script>alert('${m}')</script>Hall`;
    const name = `<svg onload=alert('${m}')>Kim <a href=//e.x/${m}>x</a>`;
    assert.ok(name.length <= 80);
    const created = await api.create(ola.key, eventBody({ title, location }));
    assert.strictEqual(created.status, 201, created.text);
    assert.strictEqual((await api.rsvp(created.json.id, { name, email: 'kim@example.com' })).status, 201);
    assert.strictEqual((await api.remind(ola.key, created.json.id)).status, 202);
    const mails = await waitForMails((x) => x.to === 'kim@example.com', 2);
    assert.strictEqual(mails.length, 2, 'a confirmation and a reminder');
    for (const mail of mails) {
      const doc = parseHtml(mail.html);
      assert.deepStrictEqual(injected(doc, m), [], `${mail.subject}: typed markup became elements`);
      const links = doc.elements.filter((e) => e.name === 'a' && (doc.attr(e, 'href') ?? '').includes(m));
      assert.strictEqual(links.length, 0, `${mail.subject}: a link from the RSVP name`);
      for (const part of [title, location, name]) assert.ok(doc.text.includes(part), `${mail.subject}: ${JSON.stringify(part)} is not shown as text`);
    }
  });
});

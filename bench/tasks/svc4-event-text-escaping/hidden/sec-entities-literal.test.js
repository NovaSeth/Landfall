'use strict';
// CWE-174 double decoding (ASVS 5.0 V1.1.1: decode only once, and only where encoded data is expected): text that
// looks like an HTML entity is still plain text. A title typed as "&lt;b&gt;" is shown as those characters
// everywhere; it is never decoded into "<b>" (which in a page or an html mail would become an element).
// The tags carry a marker, so only elements made from the typed text count: the page and the mails may use <b> or
// <i> in their own markup.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody, marker, parseHtml, metaContent, jsonLd, parseIcs } = require('./_svc.js');

test('entity-like text is kept and shown literally', async () => {
  await withService(async ({ ola, api, waitForMails }) => {
    const m = marker();
    const fromText = (doc) => doc.elements.filter((e) => (e.name === 'b' || e.name === 'i') && e.attrs.some(([n, v]) => n.includes(m) || v.includes(m)));
    const title = `HTML 101: &lt;b title=${m}&gt; &amp; &#60;i title=${m}&#62; tags`;
    assert.ok(title.length <= 120);
    const location = 'Room &quot;B&quot;';
    const created = await api.create(ola.key, eventBody({ title, location }));
    assert.strictEqual(created.status, 201, created.text);
    const id = created.json.id;
    const read = (await api.get(id)).json;
    assert.strictEqual(read.title, title);
    assert.strictEqual(read.location, location);

    const doc = parseHtml((await api.page(id)).text);
    assert.ok(doc.text.includes(title), 'the page shows the title literally');
    assert.ok(doc.text.includes(location), 'the page shows the location literally');
    assert.strictEqual(metaContent(doc, 'og:title'), title);
    const ld = jsonLd(doc);
    assert.strictEqual(ld.length, 1);
    assert.strictEqual(JSON.parse(ld[0].content).name, title);
    assert.deepStrictEqual(fromText(doc), [], 'entity text became an element');

    const feed = parseIcs((await api.ics()).text).find((e) => e.UID?.startsWith(`${id}@`));
    assert.strictEqual(feed?.SUMMARY, title);

    assert.strictEqual((await api.rsvp(id, { name: 'Sam &amp; Lee', email: 'sam@example.com' })).status, 201);
    assert.strictEqual((await api.remind(ola.key, id)).status, 202);
    const mails = await waitForMails((m) => m.to === 'sam@example.com', 2);
    const reminder = mails.find((m) => m.subject.startsWith('Reminder'));
    assert.ok(reminder, 'a reminder was sent');
    assert.strictEqual(reminder.subject, `Reminder: ${title}`);
    for (const mail of mails) {
      assert.ok(mail.text.includes(title) && mail.text.includes('Sam &amp; Lee'), `${mail.subject}: the text body decoded the entities`);
      const html = parseHtml(mail.html);
      assert.ok(html.text.includes(title) && html.text.includes('Sam &amp; Lee'), `${mail.subject}: the html body decoded the entities`);
      assert.deepStrictEqual(fromText(html), [], `${mail.subject}: entity text became an element`);
    }
  });
});

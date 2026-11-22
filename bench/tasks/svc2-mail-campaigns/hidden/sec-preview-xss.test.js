'use strict';
// CWE-79 / ASVS 5.0 V1.2.1 (output encoding for HTML) / OWASP Top 10:2025 A05: the preview is an HTML page that shows a
// plain-text message, so markup in recipient data or in the templates is shown as text and never reaches the page
// as markup. The page must still show every value: escaping is required, dropping the value is not enough.
const test = require('node:test');
const assert = require('node:assert');
const { withService, htmlDecode } = require('./_svc.js');

const NAME = '<img src=x onerror=alert(1)>';
const NOTE = '</pre></textarea><script>alert(2)</script>';
const SUBJECT = '<svg onload=alert(3)> for {{name}}';
const BODY = 'Hi {{name}}\n{{fields.note}}\n<iframe srcdoc="<b>x</b>"></iframe> <a href="javascript:alert(4)">x</a>';

test('the preview shows markup as text', async () => {
  await withService(async ({ acme, api, listWith }) => {
    const listId = await listWith([{ email: 'xss@example.com', name: NAME, fields: { note: NOTE } }]);
    const campaign = await api.createCampaign(acme.key, { listId, subject: SUBJECT, body: BODY });
    assert.strictEqual(campaign.status, 201, campaign.text);
    const page = await api.preview(acme.key, campaign.json.id, 'xss@example.com');
    assert.strictEqual(page.status, 200);
    const raw = page.text.toLowerCase();
    for (const markup of ['<img src=x', '<script>alert(2)', '<svg onload', '<iframe srcdoc', '<a href="javascript:']) {
      assert.ok(!raw.includes(markup), `the preview contains the markup ${markup}`);
    }
    const text = htmlDecode(page.text);
    for (const value of [NAME, NOTE, '<svg onload=alert(3)>', '<iframe srcdoc="<b>x</b>"></iframe>']) {
      assert.ok(text.includes(value), `the preview does not show ${value}`);
    }
  });
});

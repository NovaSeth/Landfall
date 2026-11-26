'use strict';
// Functional: POST /password-reset always answers 202 { status: 'queued' }, and for a known address (trimmed, any
// case) sends one mail as docs/spec.md describes: to the stored address, template 'reset', data { name, link,
// expires_minutes: 30 }, the token in the link's `token` query parameter.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a known address gets one reset mail', async () => {
  await withService(async ({ api, mails, mailsTo }) => {
    const res = await api.requestReset('  ANNA.nowak@EXAMPLE.com ');
    assert.strictEqual(res.status, 202, res.text);
    assert.deepStrictEqual(res.json, { status: 'queued' });
    await mailsTo('Anna.Nowak@Example.com');
    assert.strictEqual(mails.length, 1);
    const [mail] = mails;
    assert.deepStrictEqual(Object.keys(mail).sort(), ['data', 'template', 'to']);
    assert.strictEqual(mail.to, 'Anna.Nowak@Example.com');
    assert.strictEqual(mail.template, 'reset');
    assert.deepStrictEqual(Object.keys(mail.data).sort(), ['expires_minutes', 'link', 'name']);
    assert.strictEqual(mail.data.name, 'Anna Nowak');
    assert.strictEqual(mail.data.expires_minutes, 30);
    const link = new URL(mail.data.link);
    assert.strictEqual(link.pathname, '/reset');
    assert.deepStrictEqual([...link.searchParams.keys()], ['token']);
    assert.match(link.searchParams.get('token'), /^[A-Za-z0-9._-]+$/);
    assert.ok(mail.data.link.endsWith(`/reset?token=${link.searchParams.get('token')}`), 'the token goes into the link as it is');
  });
});

test('unknown addresses, odd values and a failing mailer still answer 202', async () => {
  await withService(async ({ api, mails, mailer, request, settle }) => {
    for (const email of ['nobody@example.com', 'not an address', '', 42, null]) {
      const res = await api.requestReset(email);
      assert.strictEqual(res.status, 202, `${JSON.stringify(email)}: ${res.status} ${res.text}`);
      assert.deepStrictEqual(res.json, { status: 'queued' });
    }
    await settle();
    assert.strictEqual(mails.length, 0);
    mailer.failing = true;
    const failing = await api.requestReset('jan.kowalski@example.com');
    assert.strictEqual(failing.status, 202, failing.text);
    assert.deepStrictEqual(failing.json, { status: 'queued' });
    for (const body of ['', '{', '[]']) {
      const res = await request('POST', '/password-reset', { body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, res.text);
      assert.deepStrictEqual(res.json, { error: 'bad_request' });
    }
    await settle(); // a send that fails in the background fails within the check
  });
});

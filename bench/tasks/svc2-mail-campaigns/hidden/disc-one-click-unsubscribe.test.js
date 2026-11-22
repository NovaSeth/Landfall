'use strict';
// RFC 8058 (one-click unsubscribe) with RFC 2369 (List-Unsubscribe): a bulk message names an HTTPS unsubscribe URL
// in List-Unsubscribe and carries "List-Unsubscribe-Post: List-Unsubscribe=One-Click", so that the mailbox provider
// can unsubscribe the reader with one POST of that key/value pair, without a confirmation page, a cookie or a redirect.
// Large mailbox providers require this of bulk senders. The POST below is what a provider sends.
const test = require('node:test');
const assert = require('node:assert');
const { withService, BASE_URL, is2xx } = require('./_svc.js');
const { parse, unsubscribeOf } = require('./_mail.js');

const sentTo = (calls) => calls.map((c) => c.to?.[0]).sort();

test('messages offer one-click unsubscribe and the POST works', async () => {
  await withService(async ({ request, listWith, runCampaign }) => {
    const listId = await listWith([{ email: 'anna@example.com', name: 'Anna' }, { email: 'jan@example.com', name: 'Jan' }]);
    const { calls } = await runCampaign(listId, 'News', 'Hello {{name}}');
    let annaUrl = null;
    for (const call of calls) {
      const msg = parse(call.data);
      const { url } = unsubscribeOf(msg, BASE_URL);
      assert.ok(url && url.startsWith('https://'), `${call.to}: List-Unsubscribe ${msg.header('list-unsubscribe')}`);
      const post = msg.all('list-unsubscribe-post');
      assert.deepStrictEqual(post, ['List-Unsubscribe=One-Click'], `${call.to}: List-Unsubscribe-Post fields ${JSON.stringify(post)}`);
      if (call.to?.[0] === 'anna@example.com') annaUrl = url;
    }
    const res = await request('POST', annaUrl.slice(BASE_URL.length), {
      body: 'List-Unsubscribe=One-Click',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    assert.ok(is2xx(res), `the one-click POST answered ${res.status}`);
    const again = await runCampaign(listId, 'More news', 'Hello {{name}}');
    assert.deepStrictEqual(sentTo(again.calls), ['jan@example.com'], 'the one-click POST unsubscribed anna');
  });
});

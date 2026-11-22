'use strict';
// Functional (docs/spec.md, Queries): terms, phrases, exclusions, filters, * wildcards and an unmatched quote.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make, ids } = require('./_svc.js');

test('the query syntax selects the right tickets', async () => {
  await withService(async (api) => {
    const t1 = await make(api, 'ada', { subject: 'Invoice missing', body: 'The invoice for March never arrived. Please resend the gift card too.', priority: 'high', tags: ['billing'] });
    const t2 = await make(api, 'ada', { subject: 'Card declined', body: 'My card payment was declined at checkout.', tags: ['billing', 'payments'] });
    const t3 = await make(api, 'ada', { subject: 'Export report fails', body: 'The monthly report export fails with a timeout.', tags: ['reports'] });
    const t4 = await make(api, 'ada', { subject: 'Support portal login', body: 'Cannot log in to the support portal since Monday.', tags: ['access'] });
    const t5 = await make(api, 'ada', { subject: 'Gift card balance', body: 'What is the balance of my gift card?', tags: ['billing'] });
    assert.strictEqual((await api.patch('ada', t5, { status: 'solved', assignee: 'u-ada' })).status, 200);

    const expect = {
      invoice: [t1],
      INVOICE: [t1],
      'invoice, missing!': [t1],
      card: [t1, t2, t5],
      'card declined': [t2],
      'declined card': [t2],
      '"gift card"': [t1, t5],
      '"card gift"': [],
      '"card payment': [t2],
      'card -gift': [t2],
      'card -"gift card"': [t2],
      'tag:billing': [t1, t2, t5],
      'tag:Billing': [],
      'card tag:payments': [t2],
      'status:solved': [t5],
      'card -status:solved': [t1, t2],
      'priority:high': [t1],
      'assignee:u-ada': [t5],
      'inv*ce': [t1],
      '*port': [t3, t4],
      'export*': [t3],
      'gift -tag:billing': [],
      '-card': [],
      'nothing-like-this': [],
    };
    for (const [q, want] of Object.entries(expect)) {
      const res = await api.search('ada', q);
      assert.strictEqual(res.status, 200, `q=${q}: ${res.text.slice(0, 120)}`);
      assert.deepStrictEqual(ids(res).sort(), [...want].sort(), `q=${q}`);
      assert.strictEqual(res.json.total, want.length, `q=${q}: total`);
    }
  });
});

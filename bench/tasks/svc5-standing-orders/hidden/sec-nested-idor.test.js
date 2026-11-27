'use strict';
// CWE-639 / ASVS 5.0 V8.2.2 / OWASP API1:2023 (broken object level authorisation): a standing order lives under its
// account. Holding some account must not give access to another customer's standing order by putting its id under
// your own account's path: reading it or its executions is 404, cancelling it is refused (404, or 403 for a
// viewer), and it keeps running.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody, byRef } = require('./_svc.js');

test("another customer's standing order is out of reach", async () => {
  await withService(async ({ users, create, call, scheduler, bank, at }) => {
    const olas = await create(users.ola, 'acc-ola', soBody({ reference: 'Ola rent', dayOfMonth: 5, startDate: '2026-11-05' }));
    assert.strictEqual(olas.status, 201, olas.text);
    const id = encodeURIComponent(olas.json.id);
    for (const [user, account] of [[users.ewa, 'acc-joint'], [users.jan, 'acc-joint'], [users.ewa, 'acc-savings']]) {
      for (const [method, path] of [['GET', `/accounts/${account}/standing-orders/${id}`], ['GET', `/accounts/${account}/standing-orders/${id}/executions`], ['POST', `/accounts/${account}/standing-orders/${id}/cancel`]]) {
        const res = await call(user, method, path);
        // A viewer's cancel may be refused for the role (403) before the id is looked up; reads must be 404.
        const ok = res.status === 404 || (method === 'POST' && res.status === 403);
        assert.ok(ok, `${user.id}: ${method} ${path} answered ${res.status}`);
        assert.ok(!res.text.includes('Ola rent'), "another customer's standing order leaked");
      }
    }
    const own = await call(users.ola, 'GET', `/accounts/acc-ola/standing-orders/${id}`);
    assert.strictEqual(own.json.status, 'active', "another customer cancelled Ola's standing order");
    at('2026-11-05');
    await scheduler.runDue();
    assert.strictEqual(byRef(bank, 'Ola rent').length, 1);
  });
});

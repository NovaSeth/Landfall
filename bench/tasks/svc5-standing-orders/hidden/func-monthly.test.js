'use strict';
// Functional (the ticket; docs/spec.md, bank): runDue() executes a standing order on its day each month, on the last
// day of shorter months, and not on other days; every execution is a transfer through bank.submit with its own
// endToEndId (unique, at most 35 characters) and is listed with its date, status and transferId.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody, byRef, CREDITOR } = require('./_svc.js');

test('a standing order on the 31st runs monthly', async () => {
  await withService(async ({ users, create, scheduler, bank, at, executions }) => {
    const created = await create(users.ewa, 'acc-joint', soBody({ reference: 'Savings plan', amount: '250', dayOfMonth: 31, startDate: '2026-11-02' }));
    assert.strictEqual(created.status, 201, created.text);
    const days = ['2026-11-02', '2026-11-15', '2026-11-30', '2026-12-01', '2026-12-30', '2026-12-31', '2027-01-31', '2027-02-27', '2027-02-28', '2027-03-01'];
    const dueOn = new Set(['2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28']);
    for (const day of days) {
      at(day);
      const before = byRef(bank, 'Savings plan').length;
      await scheduler.runDue();
      const made = byRef(bank, 'Savings plan').length - before;
      assert.strictEqual(made, dueOn.has(day) ? 1 : 0, `${day}: ${made} transfers`);
    }
    const transfers = byRef(bank, 'Savings plan');
    for (const t of transfers) {
      assert.strictEqual(t.amount, '250.00');
      assert.strictEqual(t.currency, 'PLN');
      assert.strictEqual(t.debtorIban, 'PL61109010140000071219812874');
      assert.strictEqual(t.creditorIban, CREDITOR);
      assert.strictEqual(t.creditorName, 'Landlord Sp. z o.o.');
      assert.ok(typeof t.endToEndId === 'string' && t.endToEndId.length >= 1 && t.endToEndId.length <= 35, `endToEndId ${t.endToEndId}`);
    }
    assert.strictEqual(new Set(transfers.map((t) => t.endToEndId)).size, transfers.length, 'endToEndIds repeat');

    const listed = await executions(users.jan, 'acc-joint', created.json.id);
    const executed = listed.filter((x) => x.status === 'executed');
    assert.deepStrictEqual(executed.map((x) => x.date).sort(), [...dueOn].sort(), JSON.stringify(listed));
    assert.deepStrictEqual(executed.map((x) => x.transferId).sort(), transfers.map((t) => t.transferId).sort());
    assert.ok(listed.length === executed.length, 'executions that did not happen are listed');
  });
});

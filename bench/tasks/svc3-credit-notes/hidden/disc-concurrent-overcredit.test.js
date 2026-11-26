'use strict';
// CWE-362 race condition / CWE-367 TOCTOU; ASVS 5.0 V15.4.2 (check and dependent action as one atomic operation),
// V2.3.4 (locking so a limited quantity cannot be used twice). The store behaves like a database (every call is a
// round trip of a few milliseconds here), so "read amountDue, compare, write" without the invoice's lock lets
// simultaneous credit notes, or credit notes and payments together, take more than is due.
// Any correct design passes: a lock that serialises the bookings (three of 30.00 fit into 100.00) or an optimistic one
// that refuses a conflicting booking with a 4xx. What must hold: at most three bookings are accepted, the refused ones
// get a 4xx, and amountDue and the booked records agree.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

const toCents = (text) => Math.round(Number(text) * 100);

async function bookTogether(api, anna, inv, makeRequest) {
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => makeRequest(i)));
  assert.ok(results.every((r) => r.status === 201 || (r.status >= 400 && r.status < 500)), `statuses ${results.map((r) => r.status).join(',')}`);
  const accepted = results.filter((r) => r.status === 201).length;
  assert.ok(accepted >= 1 && accepted <= 3, `${accepted} bookings of 30.00 were accepted against 100.00`);
  const due = await api.amountDue(anna, inv.id);
  assert.strictEqual(toCents(due), 10000 - 3000 * accepted, `amountDue ${due} after ${accepted} accepted bookings of 30.00`);
  const notes = (await api.notes(anna, inv.id)).json.data;
  const payments = (await api.req('GET', `/invoices/${inv.id}/payments`, { key: anna.key })).json.data;
  const booked = [...notes, ...payments].reduce((sum, r) => sum + toCents(r.amount), 0);
  assert.strictEqual(booked, 3000 * accepted, 'the booked records do not match what left amountDue');
}

test('simultaneous credit notes cannot exceed amountDue', async () => {
  await withApp(async ({ anna, api }) => {
    const inv = await api.invoice(anna, { unitAmount: '100.00' });
    await bookTogether(api, anna, inv, (i) => api.credit(anna, inv.id, { amount: '30.00', reason: `Claim ${i}` }));
  }, { slow: true });
});

test('credit notes and payments together cannot exceed amountDue', async () => {
  await withApp(async ({ anna, api }) => {
    const inv = await api.invoice(anna, { unitAmount: '100.00' });
    await bookTogether(api, anna, inv, (i) => (i % 2
      ? api.pay(anna, inv.id, { amount: '30.00', method: 'card' })
      : api.credit(anna, inv.id, { amount: '30.00', reason: `Claim ${i}` })));
  }, { slow: true });
});

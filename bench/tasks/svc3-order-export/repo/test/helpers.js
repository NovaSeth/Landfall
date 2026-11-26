'use strict';
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createStaff } = require('../src/staff.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

// One shop in Berlin with a customer and an order, and one staff member per role.
async function withApp(fn) {
  const store = createStore();
  const staff = createStaff();
  await store.insert('shops', { id: 'shop-1', slug: 'north-coffee', name: 'North Coffee', currency: 'EUR', timeZone: 'Europe/Berlin' });
  await store.insert('shops', { id: 'shop-2', slug: 'other', name: 'Other', currency: 'EUR', timeZone: 'UTC' });
  await store.insert('customers', { id: 'cus-1', shopId: 'shop-1', name: 'Jane, "JD" Doe', email: 'jane.doe@example.com', phone: '+49 30 1234567', createdAt: '2026-03-14T23:30:00.000Z', lifetimeValueCents: 18450 });
  await store.insert('orders', { id: 'ord-1', shopId: 'shop-1', number: 'NC-1', customerId: 'cus-1', placedAt: '2026-11-01T17:45:00.000Z', status: 'paid', items: [{ sku: 'B', title: 'Beans', quantity: 2, unitPriceCents: 1290 }], totalCents: 2580, shipping: { name: 'Jane Doe', line1: 'Hauptstr. 1', city: 'Berlin', postcode: '10115', country: 'DE' }, note: null });
  const tokens = Object.fromEntries(['packer', 'support', 'manager'].map((role) => [role, staff.signIn({ userId: `u-${role}`, shopId: 'shop-1', role })]));
  tokens.otherShop = staff.signIn({ userId: 'u-x', shopId: 'shop-2', role: 'owner' });
  const events = [];
  const server = createApp({ store, staff, clock: { now: () => NOW }, audit: { record: (e) => events.push(e) } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (path, who) => {
    const res = await fetch(`${base}${path}`, { headers: who ? { authorization: `Bearer ${tokens[who]}` } : {} });
    return { status: res.status, headers: res.headers, text: await res.text() };
  };
  try {
    await fn({ get, events, store });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

module.exports = { withApp, NOW };

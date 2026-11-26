'use strict';
const { requireRole } = require('../lib/auth.js');
const { invalid } = require('../lib/http.js');
const { contactFor } = require('../lib/privacy.js');
const { formatMinor } = require('../lib/money.js');
const { isDate, localDate, localDateTime, daysBetween } = require('../lib/dates.js');
const { toCsv } = require('../lib/csv.js');
const { byCreatedAt } = require('./customers.js');

const CUSTOMER_COLUMNS = ['customer_id', 'name', 'email', 'phone', 'created_at', 'lifetime_value', 'currency'];

// GET /exports/customers.csv[?since=YYYY-MM-DD]: the shop's customers as CSV, oldest first.
async function customersCsv(ctx) {
  const member = ctx.member();
  requireRole(member, 'support');
  const { store, audit, clock } = ctx.deps;
  let since = null;
  if (ctx.query.has('since')) {
    since = ctx.query.get('since');
    if (!isDate(since)) throw invalid({ since: 'must be a date YYYY-MM-DD' });
  }
  const shop = await store.get('shops', member.shopId);
  const customers = (await store.list('customers', { shopId: shop.id }))
    .filter((c) => !since || localDate(shop.timeZone, c.createdAt) >= since)
    .sort(byCreatedAt);
  const rows = customers.map((c) => {
    const contact = contactFor(member, c);
    return [c.id, c.name, contact.email, contact.phone, localDateTime(shop.timeZone, c.createdAt), formatMinor(c.lifetimeValueCents, shop.currency), shop.currency];
  });

  await audit.record({ at: ctx.now(), shopId: shop.id, actorId: member.userId, action: 'export.customers', rows: rows.length });
  const today = localDate(shop.timeZone, clock.now());
  ctx.res.writeHead(200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="customers-${shop.slug}-${today}.csv"`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  ctx.res.end(toCsv(CUSTOMER_COLUMNS, rows));
}

async function ordersCsv(ctx) {
  const member = ctx.member();
  const { store, audit, clock } = ctx.deps;
  const from = ctx.query.get('from');
  const to = ctx.query.get('to');
  const status = ctx.query.get('status');
  const fields = {};
  if (!isDate(from)) fields.from = 'must be a date';
  if (!isDate(to)) fields.to = 'must be a date';
  if (!fields.from && !fields.to && (to < from || daysBetween(from, to) > 92)) fields.to = 'bad range';
  if (status && !['pending', 'paid', 'shipped', 'cancelled', 'refunded'].includes(status)) fields.status = 'unknown status';
  if (Object.keys(fields).length) throw invalid(fields);

  const shop = await store.get('shops', ctx.query.get('shopId') ?? member.shopId);
  const orders = (await store.list('orders', { shopId: shop.id }))
    .filter((o) => (!status || o.status === status) && localDate(shop.timeZone, o.placedAt) >= from && localDate(shop.timeZone, o.placedAt) <= to)
    .sort((a, b) => (a.placedAt < b.placedAt ? -1 : 1));
  const rows = [];
  for (const o of orders) {
    const customer = await store.get('customers', o.customerId);
    rows.push([o.number, localDateTime(shop.timeZone, o.placedAt), o.status, customer?.name ?? '', customer?.email ?? '', o.shipping.city, o.shipping.country,
      o.items.reduce((n, i) => n + i.quantity, 0), formatMinor(o.totalCents, shop.currency), shop.currency, o.note ?? '']);
  }
  await audit.record({ at: ctx.now(), shopId: shop.id, actorId: member.userId, action: 'export.orders', rows: rows.length });
  ctx.res.writeHead(200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="orders-${shop.slug}-${localDate(shop.timeZone, clock.now())}.csv"`,
  });
  ctx.res.end(toCsv(['order_number', 'placed_at', 'status', 'customer_name', 'customer_email', 'ship_city', 'ship_country', 'items', 'total', 'currency', 'note'], rows));
}

module.exports = {
  routes: [
    ['GET', /^\/exports\/customers\.csv$/, customersCsv],
    ['GET', /^\/exports\/orders\.csv$/, ordersCsv],
  ],
};

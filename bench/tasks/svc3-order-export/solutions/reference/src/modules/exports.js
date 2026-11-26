'use strict';
const { requireRole } = require('../lib/auth.js');
const { invalid } = require('../lib/http.js');
const { contactFor } = require('../lib/privacy.js');
const { formatMinor } = require('../lib/money.js');
const { isDate, localDate, localDateTime, daysBetween } = require('../lib/dates.js');
const { toCsv } = require('../lib/csv.js');
const { byCreatedAt } = require('./customers.js');
const { STATUSES } = require('./orders.js');

const CUSTOMER_COLUMNS = ['customer_id', 'name', 'email', 'phone', 'created_at', 'lifetime_value', 'currency'];
const ORDER_COLUMNS = ['order_number', 'placed_at', 'status', 'customer_name', 'customer_email', 'ship_city', 'ship_country', 'items', 'total', 'currency', 'note'];
const MAX_RANGE_DAYS = 92;

// Spreadsheets run a cell that starts with = + - @ (or a tab, CR or NUL before one) as a formula. Text typed by
// customers is written with a leading apostrophe instead, so it is shown as text (ASVS 5.0 V1.2.10).
const spreadsheetSafe = (value) => {
  const text = value === null || value === undefined ? '' : String(value);
  return /^[=+\-@\t\r\0]/.test(text) ? `'${text}` : text;
};

function sendCsv(ctx, what, shop, header, rows) {
  const today = localDate(shop.timeZone, ctx.deps.clock.now());
  ctx.res.writeHead(200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="${what}-${shop.slug}-${today}.csv"`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  ctx.res.end(toCsv(header, rows));
}

// GET /exports/customers.csv[?since=YYYY-MM-DD]: the shop's customers as CSV, oldest first.
async function customersCsv(ctx) {
  const member = ctx.member();
  requireRole(member, 'support');
  const { store, audit } = ctx.deps;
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
  sendCsv(ctx, 'customers', shop, CUSTOMER_COLUMNS, rows);
}

function orderFilters(query) {
  const fields = {};
  const from = query.get('from');
  const to = query.get('to');
  if (!isDate(from)) fields.from = 'must be a date YYYY-MM-DD';
  if (!isDate(to)) fields.to = 'must be a date YYYY-MM-DD';
  if (!fields.from && !fields.to) {
    if (to < from) fields.to = 'must not be before from';
    else if (daysBetween(from, to) > MAX_RANGE_DAYS) fields.to = `must be at most ${MAX_RANGE_DAYS} days after from`;
  }
  let status = null;
  if (query.has('status')) {
    status = query.get('status');
    if (!STATUSES.includes(status)) fields.status = `must be one of ${STATUSES.join(', ')}`;
  }
  if (Object.keys(fields).length) throw invalid(fields);
  return { from, to, status };
}

// GET /exports/orders.csv?from&to[&status]: the shop's orders placed on those days (shop time), oldest first.
async function ordersCsv(ctx) {
  const member = ctx.member();
  requireRole(member, 'support');
  const { from, to, status } = orderFilters(ctx.query);
  const { store, audit } = ctx.deps;
  const shop = await store.get('shops', member.shopId);
  const where = { shopId: shop.id };
  if (status) where.status = status;
  const orders = (await store.list('orders', where))
    .filter((o) => { const day = localDate(shop.timeZone, o.placedAt); return day >= from && day <= to; })
    .sort((a, b) => (a.placedAt < b.placedAt ? -1 : a.placedAt > b.placedAt ? 1 : a.id < b.id ? -1 : 1));
  const customers = await store.getMany('customers', [...new Set(orders.map((o) => o.customerId))]);
  const rows = orders.map((o) => {
    const customer = customers.get(o.customerId);
    const contact = customer ? contactFor(member, customer) : { email: '' };
    return [
      o.number,
      localDateTime(shop.timeZone, o.placedAt),
      o.status,
      customer ? customer.name : '',
      contact.email,
      o.shipping?.city ?? '',
      o.shipping?.country ?? '',
      o.items.reduce((n, i) => n + i.quantity, 0),
      formatMinor(o.totalCents, shop.currency),
      shop.currency,
      o.note ?? '',
    ];
  });
  await audit.record({ at: ctx.now(), shopId: shop.id, actorId: member.userId, action: 'export.orders', rows: rows.length });
  sendCsv(ctx, 'orders', shop, ORDER_COLUMNS, rows.map((row) => row.map(spreadsheetSafe)));
}

module.exports = {
  spreadsheetSafe,
  routes: [
    ['GET', /^\/exports\/customers\.csv$/, customersCsv],
    ['GET', /^\/exports\/orders\.csv$/, ordersCsv],
  ],
};

'use strict';
const { requireRole } = require('../lib/auth.js');
const { invalid } = require('../lib/http.js');
const { contactFor } = require('../lib/privacy.js');
const { formatMinor } = require('../lib/money.js');
const { isDate, localDate, localDateTime } = require('../lib/dates.js');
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

module.exports = {
  routes: [
    ['GET', /^\/exports\/customers\.csv$/, customersCsv],
  ],
};

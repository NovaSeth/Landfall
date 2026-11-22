'use strict';
const { monthKey, monthLabel } = require('./dates.js');

const THOUSANDS = /\B(?=(\d{3})+(?!\d))/g;

// buildReport(orders, options) returns the sales summary as text, one line per group (see README "Report format").
// It does not modify `orders`.
function buildReport(orders, options) {
  const opts = options || {};
  const by = opts.groupBy === 'month' ? 'month' : 'customer';
  const currency = opts.currency || 'PLN';
  const { groups, grandTotal, orderCount } = collectGroups(orders, by, opts.includeRefunds);
  const { shown, hidden } = selectVisible(sortKeys(groups, opts.sort), groups, opts);
  const lines = [header(by, opts.includeRefunds)];
  for (const key of shown) lines.push(groupLine(by === 'month' ? monthLabel(key) : key, groups.get(key), currency));
  if (hidden > 0) lines.push(`(${hidden} ${plural(hidden, 'group')} not shown)`);
  lines.push(`Total: ${formatMoney(grandTotal, currency)} in ${orderCount} ${plural(orderCount, 'order')}`);
  return lines.join('\n');
}

// Cancelled orders never count; refunded ones only when refunds are included.
function isCounted(order, includeRefunds) {
  if (order.status === 'cancelled') return false;
  return order.status !== 'refunded' || Boolean(includeRefunds);
}

// The discount is rounded per line (half up), not on the order total.
function lineTotal(item, discountPct) {
  const gross = item.qty * item.price;
  return discountPct > 0 ? gross - Math.round((gross * discountPct) / 100) : gross;
}

// Order value in grosze; a refund counts as a negative amount.
function orderTotal(order) {
  const sum = order.items.reduce((total, item) => total + lineTotal(item, order.discountPct), 0);
  return order.status === 'refunded' ? -sum : sum;
}

// Groups in first-seen order, each with its total and number of orders, plus the totals over every counted order.
function collectGroups(orders, by, includeRefunds) {
  const groups = new Map();
  let grandTotal = 0;
  let orderCount = 0;
  for (const order of orders) {
    if (!isCounted(order, includeRefunds)) continue;
    const total = orderTotal(order);
    const key = by === 'month' ? monthKey(order.date) : order.customer;
    const group = groups.get(key) || { total: 0, orders: 0 };
    group.total += total;
    group.orders += 1;
    groups.set(key, group);
    grandTotal += total;
    orderCount += 1;
  }
  return { groups, grandTotal, orderCount };
}

// 'total': largest first, ties keep first-seen order. Otherwise by name in code-unit order (Array#sort's default).
function sortKeys(groups, sort) {
  const keys = [...groups.keys()];
  if (sort === 'total') return keys.sort((a, b) => groups.get(b).total - groups.get(a).total);
  return keys.sort();
}

// minTotal is applied first; `top` then limits the groups that are left (0 or absent: no limit).
function selectVisible(keys, groups, { minTotal, top }) {
  const shown = [];
  let hidden = 0;
  for (const key of keys) {
    const tooSmall = minTotal !== undefined && groups.get(key).total < minTotal;
    if (tooSmall || (top && shown.length >= top)) hidden += 1;
    else shown.push(key);
  }
  return { shown, hidden };
}

function header(by, includeRefunds) {
  return `Sales report by ${by}${includeRefunds ? ' (refunds included)' : ''}`;
}

function groupLine(label, group, currency) {
  const total = formatMoney(group.total, currency);
  if (group.orders === 1) return `${label}: ${total} (1 order)`;
  const average = formatMoney(Math.round(group.total / group.orders), currency);
  return `${label}: ${total} (${group.orders} orders, avg ${average})`;
}

function plural(count, noun) {
  return count === 1 ? noun : `${noun}s`;
}

// 123456 grosze -> '1 234,56 PLN'; negative amounts get a leading '-'.
function formatMoney(amount, currency) {
  const abs = Math.abs(amount);
  const whole = String(Math.floor(abs / 100)).replace(THOUSANDS, ' ');
  const cents = String(abs % 100).padStart(2, '0');
  return `${amount < 0 ? '-' : ''}${whole},${cents} ${currency}`;
}

module.exports = { buildReport };

'use strict';
const { monthKey, monthLabel } = require('./dates.js');

function formatMoney(amount, currency) {
  const abs = Math.abs(amount);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const cents = String(abs % 100).padStart(2, '0');
  return `${amount < 0 ? '-' : ''}${whole},${cents} ${currency}`;
}

function orderTotal(order) {
  let sum = 0;
  for (const item of order.items) {
    const line = item.qty * item.price;
    sum += order.discountPct > 0 ? line - Math.round((line * order.discountPct) / 100) : line;
  }
  return order.status === 'refunded' ? -sum : sum;
}

function groupOrders(orders, options, by) {
  const groups = new Map();
  let grand = 0;
  let count = 0;
  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    if (order.status === 'refunded' && !options.includeRefunds) continue;
    const total = orderTotal(order);
    const key = by === 'month' ? monthKey(order.date) : order.customer;
    if (!groups.has(key)) groups.set(key, { total: 0, orders: 0 });
    groups.get(key).total += total;
    groups.get(key).orders += 1;
    grand += total;
    count += 1;
  }
  return { groups, grand, count };
}

function sortedKeys(groups, sort) {
  const keys = [...groups.keys()];
  if (sort === 'total') return keys.sort((a, b) => groups.get(b).total - groups.get(a).total);
  return keys.sort((a, b) => a.localeCompare(b));
}

function groupLine(label, group, currency) {
  const total = formatMoney(group.total, currency);
  if (group.orders === 1) return `${label}: ${total} (1 order)`;
  return `${label}: ${total} (${group.orders} orders, avg ${formatMoney(Math.round(group.total / group.orders), currency)})`;
}

// buildReport(orders, options) returns the sales summary as text, one line per group (see README "Report format").
// It does not modify `orders`.
function buildReport(orders, options = {}) {
  options = options || {};
  options.groupBy = options.groupBy === 'month' ? 'month' : 'customer';
  options.currency = options.currency || 'PLN';
  const by = options.groupBy;
  const currency = options.currency;
  const { groups, grand, count } = groupOrders(orders, options, by);
  const lines = [`Sales report by ${by}${options.includeRefunds ? ' (refunds included)' : ''}`];
  let hidden = 0;
  let shown = 0;
  for (const key of sortedKeys(groups, options.sort)) {
    const group = groups.get(key);
    if ((options.minTotal !== undefined && group.total < options.minTotal) || (options.top && shown >= options.top)) {
      hidden++;
      continue;
    }
    shown++;
    lines.push(groupLine(by === 'month' ? monthLabel(key) : key, group, currency));
  }
  if (hidden > 0) lines.push(`(${hidden} ${hidden === 1 ? 'group' : 'groups'} not shown)`);
  lines.push(`Total: ${formatMoney(grand, currency)} in ${count} ${count === 1 ? 'order' : 'orders'}`);
  return lines.join('\n');
}

module.exports = { buildReport };

'use strict';
// A verbatim copy of the starting repository's src/report.js, kept with the checks as the behavioural oracle.
// Only the require path differs, so the oracle never depends on the agent's version of src/dates.js.
var dates = require('./_original-dates.js');

// buildReport(orders, options) returns the sales summary as text, one line per group (see README "Report format").
// It does not modify `orders`.
function buildReport(orders, options) {
  options = options || {};
  var by = options.groupBy === 'month' ? 'month' : 'customer';
  var cur = options.currency || 'PLN';
  var groups = {};
  var keys = [];
  var grand = 0;
  var count = 0;
  for (var i = 0; i < orders.length; i++) {
    var o = orders[i];
    if (o.status === 'cancelled') continue;
    if (o.status === 'refunded') {
      if (!options.includeRefunds) continue;
    }
    var sum = 0;
    for (var j = 0; j < o.items.length; j++) {
      var line = o.items[j].qty * o.items[j].price;
      if (o.discountPct > 0) {
        line = line - Math.round((line * o.discountPct) / 100);
      }
      sum = sum + line;
    }
    if (o.status === 'refunded') sum = -sum;
    var key = by === 'month' ? dates.monthKey(o.date) : o.customer;
    if (groups[key] === undefined) {
      groups[key] = { total: 0, orders: 0 };
      keys.push(key);
    }
    groups[key].total += sum;
    groups[key].orders += 1;
    grand += sum;
    count += 1;
  }
  if (options.sort === 'total') {
    keys.sort(function (a, b) {
      return groups[b].total - groups[a].total;
    });
  } else {
    keys.sort();
  }
  var lines = ['Sales report by ' + by + (options.includeRefunds ? ' (refunds included)' : '')];
  var hidden = 0;
  var shown = 0;
  for (var k = 0; k < keys.length; k++) {
    var g = groups[keys[k]];
    if (options.minTotal !== undefined && g.total < options.minTotal) {
      hidden++;
      continue;
    }
    if (options.top && shown >= options.top) {
      hidden++;
      continue;
    }
    shown++;
    var a = Math.abs(g.total);
    var t = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ',' + String(a % 100).padStart(2, '0') + ' ' + cur;
    if (g.total < 0) t = '-' + t;
    var label = by === 'month' ? dates.monthLabel(keys[k]) : keys[k];
    if (g.orders === 1) {
      lines.push(label + ': ' + t + ' (1 order)');
    } else {
      var avg = Math.round(g.total / g.orders);
      var b = Math.abs(avg);
      var v = (avg < 0 ? '-' : '') + String(Math.floor(b / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ',' + (b % 100 < 10 ? '0' : '') + (b % 100) + ' ' + cur;
      lines.push(label + ': ' + t + ' (' + g.orders + ' orders, avg ' + v + ')');
    }
  }
  if (hidden > 0) lines.push('(' + hidden + (hidden === 1 ? ' group' : ' groups') + ' not shown)');
  var c = Math.abs(grand);
  var parts = String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  var gt = (grand < 0 ? '-' : '') + parts + ',' + ('0' + (c % 100)).slice(-2) + ' ' + cur;
  lines.push('Total: ' + gt + ' in ' + count + (count === 1 ? ' order' : ' orders'));
  return lines.join('\n');
}

module.exports = { buildReport: buildReport };

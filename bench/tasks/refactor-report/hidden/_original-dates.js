'use strict';
// A verbatim copy of the starting repository's src/dates.js, used by the oracle in _original-report.js.
// Calendar helpers shared by the report and the monthly e-mail. Dates are plain 'YYYY-MM-DD' strings (no time zones).
var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// monthKey('2026-03-14') -> '2026-03'
function monthKey(date) {
  return date.slice(0, 7);
}

// monthLabel('2026-03') -> 'March 2026'
function monthLabel(key) {
  var parts = key.split('-');
  return MONTHS[parseInt(parts[1], 10) - 1] + ' ' + parts[0];
}

module.exports = { monthKey: monthKey, monthLabel: monthLabel };

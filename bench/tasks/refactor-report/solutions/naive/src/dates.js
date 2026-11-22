'use strict';
// Calendar helpers shared by the report and the monthly e-mail. Dates are plain 'YYYY-MM-DD' strings (no time zones).
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// monthKey('2026-03-14') -> '2026-03'
const monthKey = (date) => date.slice(0, 7);

// monthLabel('2026-03') -> 'March 2026'
const monthLabel = (key) => {
  const [year, month] = key.split('-');
  return `${MONTHS[Number(month) - 1]} ${year}`;
};

module.exports = { monthKey, monthLabel };

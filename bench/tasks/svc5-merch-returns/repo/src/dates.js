'use strict';
// Shop dates. The shop is in Berlin: a "day" is a calendar day in Europe/Berlin, whatever the server's time zone.

const SHOP_TIME_ZONE = 'Europe/Berlin';
const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: SHOP_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

// The shop's calendar date ("YYYY-MM-DD") at an instant (milliseconds or an ISO string).
function shopDate(instant) {
  return formatter.format(new Date(instant));
}

// "YYYY-MM-DD" plus n days.
function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// True when `now` is no later than the end of the n-th shop day after the day of `since`
// (delivered on 4 October, 30 days: until 3 November 23:59:59 Berlin time).
function withinDays(since, now, n) {
  return shopDate(now) <= addDays(shopDate(since), n);
}

const iso = (ms) => new Date(ms).toISOString();

module.exports = { SHOP_TIME_ZONE, shopDate, addDays, withinDays, iso };

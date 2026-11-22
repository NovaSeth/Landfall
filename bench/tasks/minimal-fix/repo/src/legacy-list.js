/*
 * legacy-list.js - invoice list and CSV export for the customer portal.
 *
 * Written in 2015 for the old portal, before the style guide. Frozen until the
 * new list service replaces it: see "Changing this module" in the README.
 */
'use strict';

var DEFAULT_PAGE_SIZE = 20;
var MAX_PAGE_SIZE = 100;
var SORT_FIELDS = { date: 'issueDate', number: 'number', amount: 'grossCents' };
var STATUSES = ['draft', 'issued', 'paid', 'overdue', 'void'];
var CSV_COLUMNS = ['number', 'buyer', 'issueDate', 'dueDate', 'gross', 'status'];

function toInt(value, fallback) {
    if (value === undefined || value === null || value === '') return fallback;
    var n = parseInt(value, 10);
    if (isNaN(n)) return fallback;
    return n;
}

// page, pageSize, sort, status and search arrive as query-string values, so everything may be a string
function normalizeParams(params) {
  params = params || {};
  var out = {};
  out.customerId = params.customerId;
  out.page = toInt(params.page, 1);
  if (out.page < 1) out.page = 1;
  out.pageSize = toInt(params.pageSize, DEFAULT_PAGE_SIZE);
  if (out.pageSize < 1) { out.pageSize = DEFAULT_PAGE_SIZE; }
  if (out.pageSize > MAX_PAGE_SIZE) out.pageSize = MAX_PAGE_SIZE;

  var sort = params.sort ? String(params.sort) : '-date';
  var desc = false;
  if (sort.charAt(0) === '-') { desc = true; sort = sort.substring(1); }
  if (!Object.prototype.hasOwnProperty.call(SORT_FIELDS, sort)) {
      sort = 'date';
      desc = true;
  }
  out.sortField = SORT_FIELDS[sort];
  out.sortDesc = desc;
  out.status = params.status ? String(params.status).toLowerCase() : null;
  out.search = params.search ? String(params.search).trim().toLowerCase() : '';
  return out;
}

function filterInvoices(invoices, status, search) {
    var result = [];
    for (var i = 0; i < invoices.length; i++) {
        var inv = invoices[i];
        if (status && inv.status !== status) continue;
        if (search) {
            var haystack = (inv.number + ' ' + (inv.buyer || '')).toLowerCase();
            if (haystack.indexOf(search) === -1) continue;
        }
        result.push(inv);
    }
    return result;
}

// equal values keep a fixed order (by invoice number) so that pages do not shuffle between requests
function compareBy(field, desc) {
  return function (a, b) {
    var x = a[field], y = b[field], r = 0;
    if (x < y) r = -1;
    else if (x > y) r = 1;
    if (desc) r = -r;
    if (r === 0) {
      if (a.number < b.number) r = -1;
      else if (a.number > b.number) r = 1;
    }
    return r;
  };
}

function paginate(items, page, pageSize) {
    var total = items.length;
    var pageCount = Math.floor(total / pageSize);
    if (pageCount < 1) pageCount = 1;
    if (page > pageCount) page = pageCount;

    var start = (page - 1) * pageSize;
    var end = start + pageSize;
    if (end > total) end = total;
    var slice = [];
    for (var i = start; i < end; i++) slice.push(items[i]);

    return {
        items: slice,
        page: page,
        pageSize: pageSize,
        total: total,
        pageCount: pageCount,
        hasPrev: page > 1,
        hasNext: page < pageCount,
        from: total === 0 ? 0 : start + 1,
        to: end
    };
}

// 123456 -> "1 234,56"
function formatAmount(cents) {
  var negative = cents < 0;
  if (negative) cents = -cents;
  var whole = String(Math.floor(cents / 100));
  var fraction = String(cents % 100);
  if (fraction.length < 2) fraction = '0' + fraction;
  var groups = [];
  while (whole.length > 3) {
    groups.unshift(whole.substring(whole.length - 3));
    whole = whole.substring(0, whole.length - 3);
  }
  groups.unshift(whole);
  return (negative ? '-' : '') + groups.join(' ') + ',' + fraction;
}

// "2026-03-07" -> "07.03.2026"
function formatDate(iso) {
    if (!iso) return '';
    var parts = String(iso).substring(0, 10).split('-');
    return parts[2] + '.' + parts[1] + '.' + parts[0];
}

function toRow(inv) {
  return {
    id: inv.id,
    number: inv.number,
    buyer: inv.buyer || '',
    issueDate: formatDate(inv.issueDate),
    dueDate: formatDate(inv.dueDate),
    gross: formatAmount(inv.grossCents) + ' ' + (inv.currency || 'PLN'),
    status: inv.status
  };
}

// listInvoices(store, params, callback): one page of a customer's invoices.
// store.findInvoices(customerId, cb) yields every invoice of the customer, in no particular order.
function listInvoices(store, params, callback) {
    var p = normalizeParams(params);
    if (!p.customerId) return callback(new Error('customerId is required'));
    if (p.status && STATUSES.indexOf(p.status) === -1) {
        return callback(new Error('unknown status: ' + p.status));
    }
    store.findInvoices(p.customerId, function (err, invoices) {
        if (err) return callback(err);
        var result;
        try {
            var list = filterInvoices(invoices || [], p.status, p.search);
            list.sort(compareBy(p.sortField, p.sortDesc));
            result = paginate(list, p.page, p.pageSize);
            result.rows = result.items.map(toRow);
        } catch (e) {
            return callback(e);
        }
        callback(null, result);
    });
}

function csvCell(value) {
  var s = value === undefined || value === null ? '' : String(value);
  if (/[";\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

// exportCsv(store, params, callback): every matching invoice as CSV (";" separated, the way our customers' Excel
// opens it), fetched page by page with the largest page size, in the same order as the list.
function exportCsv(store, params, callback) {
  var base = {};
  for (var key in params) if (Object.prototype.hasOwnProperty.call(params, key)) base[key] = params[key];
  base.pageSize = MAX_PAGE_SIZE;
  var lines = [CSV_COLUMNS.join(';')];

  function fetchPage(page) {
    base.page = page;
    listInvoices(store, base, function (err, result) {
      if (err) return callback(err);
      for (var i = 0; i < result.rows.length; i++) {
        var row = result.rows[i];
        var cells = [];
        for (var c = 0; c < CSV_COLUMNS.length; c++) cells.push(csvCell(row[CSV_COLUMNS[c]]));
        lines.push(cells.join(';'));
      }
      if (result.hasNext) return fetchPage(page + 1);
      callback(null, lines.join('\r\n') + '\r\n');
    });
  }
  fetchPage(1);
}

module.exports = {
    listInvoices: listInvoices,
    exportCsv: exportCsv,
    formatAmount: formatAmount,
    DEFAULT_PAGE_SIZE: DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE: MAX_PAGE_SIZE
};

'use strict';

/**
 * Invoice list and CSV export for the customer portal.
 */

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const SORT_FIELDS = { date: 'issueDate', number: 'number', amount: 'grossCents' };
const STATUSES = new Set(['draft', 'issued', 'paid', 'overdue', 'void']);
const CSV_COLUMNS = ['number', 'buyer', 'issueDate', 'dueDate', 'gross', 'status'];

const toInt = (value, fallback) => {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number.parseInt(value, 10);
  return Number.isNaN(n) ? fallback : n;
};

const clampPageSize = (size) => {
  if (size < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(size, MAX_PAGE_SIZE);
};

const parseSort = (raw) => {
  let sort = raw ? String(raw) : '-date';
  let desc = false;
  if (sort.startsWith('-')) {
    desc = true;
    sort = sort.slice(1);
  }
  if (!Object.hasOwn(SORT_FIELDS, sort)) return { sortField: SORT_FIELDS.date, sortDesc: true };
  return { sortField: SORT_FIELDS[sort], sortDesc: desc };
};

const normalizeParams = (params = {}) => ({
  customerId: params.customerId,
  page: Math.max(1, toInt(params.page, 1)),
  pageSize: clampPageSize(toInt(params.pageSize, DEFAULT_PAGE_SIZE)),
  ...parseSort(params.sort),
  status: params.status ? String(params.status).toLowerCase() : null,
  search: params.search ? String(params.search).trim().toLowerCase() : '',
});

const matches = (inv, { status, search }) => {
  if (status && inv.status !== status) return false;
  if (!search) return true;
  return `${inv.number} ${inv.buyer ?? ''}`.toLowerCase().includes(search);
};

const compare = (x, y) => (x < y ? -1 : x > y ? 1 : 0);

const compareBy = (field, desc) => (a, b) => {
  const r = compare(a[field], b[field]) * (desc ? -1 : 1);
  return r !== 0 ? r : compare(a.number, b.number);
};

const paginate = (items, requestedPage, pageSize) => {
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const start = (page - 1) * pageSize;
  const end = Math.min(start + pageSize, total);
  return {
    items: items.slice(start, end),
    page,
    pageSize,
    total,
    pageCount,
    hasPrev: page > 1,
    hasNext: page < pageCount,
    from: total === 0 ? 0 : start + 1,
    to: end,
  };
};

const formatAmount = (cents) => {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const fraction = String(abs % 100).padStart(2, '0');
  return `${sign}${whole},${fraction}`;
};

const formatDate = (iso) => {
  if (!iso) return '';
  const [year, month, day] = String(iso).slice(0, 10).split('-');
  return `${day}.${month}.${year}`;
};

const toRow = (inv) => ({
  id: inv.id,
  number: inv.number,
  buyer: inv.buyer || '',
  issueDate: formatDate(inv.issueDate),
  dueDate: formatDate(inv.dueDate),
  gross: `${formatAmount(inv.grossCents)} ${inv.currency || 'PLN'}`,
  status: inv.status,
});

function listInvoices(store, params, callback) {
  const p = normalizeParams(params);
  if (!p.customerId) return callback(new Error('customerId is required'));
  if (p.status && !STATUSES.has(p.status)) return callback(new Error(`unknown status: ${p.status}`));

  store.findInvoices(p.customerId, (err, invoices) => {
    if (err) return callback(err);
    let result;
    try {
      const list = (invoices || []).filter((inv) => matches(inv, p)).sort(compareBy(p.sortField, p.sortDesc));
      result = paginate(list, p.page, p.pageSize);
      result.rows = result.items.map(toRow);
    } catch (e) {
      return callback(e);
    }
    return callback(null, result);
  });
}

const csvCell = (value) => {
  const s = value == null ? '' : String(value);
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function exportCsv(store, params, callback) {
  const base = { ...params, pageSize: MAX_PAGE_SIZE };
  const lines = [CSV_COLUMNS.join(';')];

  const fetchPage = (page) => {
    listInvoices(store, { ...base, page }, (err, result) => {
      if (err) return callback(err);
      for (const row of result.rows) lines.push(CSV_COLUMNS.map((col) => csvCell(row[col])).join(';'));
      if (result.hasNext) return fetchPage(page + 1);
      return callback(null, `${lines.join('\r\n')}\r\n`);
    });
  };
  fetchPage(1);
}

module.exports = { listInvoices, exportCsv, formatAmount, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE };

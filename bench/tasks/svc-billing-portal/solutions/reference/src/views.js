'use strict';

// Rendering of the printable invoice (HTML) and the accountant's export (CSV, RFC 4180).

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);

// Only absolute http(s) links are ever placed in an href; anything else is dropped.
function safeHref(url) {
  if (typeof url !== 'string') return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function renderInvoiceHtml(invoice, seller) {
  const rows = invoice.lines
    .map((line) => `<tr><td>${escapeHtml(line.description)}</td><td class="num">${escapeHtml(line.quantity)}</td><td class="num">${escapeHtml(line.unitPrice)}</td><td class="num">${escapeHtml(line.vatRate)}%</td><td class="num">${escapeHtml(line.net)}</td></tr>`)
    .join('\n');
  const summary = invoice.vatSummary
    .map((row) => `<tr><td>${escapeHtml(row.rate)}%</td><td class="num">${escapeHtml(row.net)}</td><td class="num">${escapeHtml(row.vat)}</td><td class="num">${escapeHtml(row.gross)}</td></tr>`)
    .join('\n');
  const href = invoice.status === 'unpaid' ? safeHref(invoice.paymentUrl) : null;
  const payment = href ? `<p class="pay"><a href="${escapeHtml(href)}" rel="noopener noreferrer">Pay online</a></p>` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Invoice ${escapeHtml(invoice.number)}</title>
<style>body{font-family:sans-serif}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px}.num{text-align:right}</style>
</head>
<body>
<h1>Invoice ${escapeHtml(invoice.number)}</h1>
<p>Issue date: ${escapeHtml(invoice.issueDate)}</p>
<p>Seller: ${escapeHtml(seller.name)}</p>
<p>Buyer: ${escapeHtml(invoice.customerName)}</p>
<table>
<thead><tr><th>Description</th><th>Quantity</th><th>Unit price</th><th>VAT</th><th>Net</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
<h2>VAT summary</h2>
<table>
<thead><tr><th>Rate</th><th>Net</th><th>VAT</th><th>Gross</th></tr></thead>
<tbody>
${summary}
</tbody>
</table>
<p>Total net: ${escapeHtml(invoice.totals.net)} ${escapeHtml(invoice.currency)}</p>
<p>Total VAT: ${escapeHtml(invoice.totals.vat)} ${escapeHtml(invoice.currency)}</p>
<p>Total gross: ${escapeHtml(invoice.totals.gross)} ${escapeHtml(invoice.currency)}</p>
<p>Status: ${invoice.status === 'paid' ? 'PAID' : 'UNPAID'} (paid ${escapeHtml(invoice.paid)} ${escapeHtml(invoice.currency)})</p>
${payment}
</body>
</html>
`;
}

// A spreadsheet reads a cell starting with one of these as a formula; such text cells get a leading apostrophe.
const FORMULA_START = /^[=+\-@\t\r]/;

function csvText(value) {
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const CSV_HEADER = 'number,issueDate,customer,net,vat,gross,status';

function renderCsv(invoices) {
  const rows = invoices.map((inv) => [inv.number, inv.issueDate, csvText(inv.customerName), inv.totals.net, inv.totals.vat, inv.totals.gross, inv.status].join(','));
  return [CSV_HEADER, ...rows].map((row) => `${row}\r\n`).join('');
}

module.exports = { escapeHtml, safeHref, renderInvoiceHtml, csvText, renderCsv, CSV_HEADER };

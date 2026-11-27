'use strict';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Names come from uploads and from the shared drive: they are text, escaped for element content and quoted attributes.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

// The address of a place in the library: every name percent-encoded, so '#', '?', '%' and spaces survive the trip.
function addressOf(names, folder) {
  const encoded = names.map((name) => encodeURIComponent(name)).join('/');
  if (!encoded) return '/library/';
  return `/library/${encoded}${folder ? '/' : ''}`;
}

function layout(title, body) {
  return [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8">',
    `<title>${escapeHtml(title)} - Riverside Choir library</title>`,
    '</head><body>',
    `<h1>${escapeHtml(title)}</h1>`,
    body,
    '</body></html>',
  ].join('\n');
}

// The page of a folder. names: the names on the folder's path ([] for the top folder); entries: from listFolder.
function folderPage(names, entries) {
  const title = names.length ? names[names.length - 1] : 'Library';
  const parent = names.length ? `<p><a href="${escapeHtml(addressOf(names.slice(0, -1), true))}">Up</a></p>` : '';
  const items = entries.map((entry) => {
    const href = addressOf([...names, entry.name], entry.folder);
    const label = `${entry.name}${entry.folder ? '/' : ''}`;
    return `<li><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></li>`;
  });
  return layout(title, `${parent}\n<ul>\n${items.join('\n')}\n</ul>`);
}

// A page with a message; title and message are text.
function messagePage(title, message) {
  return layout(title, `<p>${escapeHtml(message)}</p>`);
}

module.exports = { folderPage, messagePage, escapeHtml, addressOf };

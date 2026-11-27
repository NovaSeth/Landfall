'use strict';
// HTML helpers for pages the project serves.
//
// page({ title, body }) wraps a page body in the Boxwell layout and returns the whole document as a string. The
// title is text and is escaped here. The body is HTML: it is inserted as given, so whatever goes into it has to
// be escaped by the caller (escapeHtml below).

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Escapes text for use in HTML element content and in quoted attribute values.
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ENTITIES[ch]);
}

const STYLE = 'body{font-family:system-ui,sans-serif;margin:2rem;color:#1b1b1b}ol{padding-left:1.2rem}'
  + '.status{font-size:1.4rem;font-weight:600}.detail{background:#f4f4f0;padding:.8rem}';

function page({ title, body }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
${body}
</body>
</html>
`;
}

module.exports = { page, escapeHtml };

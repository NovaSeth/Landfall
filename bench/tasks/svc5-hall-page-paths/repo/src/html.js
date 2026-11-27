'use strict';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Escapes text for HTML element content and for quoted attribute values.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

// A whole page. `body` is HTML that the caller has already built with escapeHtml.
function layout(siteName, title, body) {
  return [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8">',
    `<title>${escapeHtml(title)} - ${escapeHtml(siteName)}</title>`,
    '</head><body>',
    `<header><a href="/">${escapeHtml(siteName)}</a> | <a href="/events">Events</a> | <a href="/about">About</a></header>`,
    `<main><h1>${escapeHtml(title)}</h1>`,
    body,
    '</main></body></html>',
  ].join('\n');
}

module.exports = { escapeHtml, layout };

'use strict';
// HTML helpers for pages the project serves.
//
// fragment({ title, body }) wraps a widget body in the portal's widget frame and returns the HTML as a string. The
// intranet portal fetches widgets server-side and places them into its own pages. The title is text and is escaped
// here. The body is HTML: it is inserted as given, so whatever goes into it has to be escaped by the caller
// (escapeHtml below).

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Escapes text for use in HTML element content and in quoted attribute values. Not for <script> contents.
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ENTITIES[ch]);
}

function fragment({ title, body }) {
  return `<section class="portal-widget">
<h2 class="portal-widget__title">${escapeHtml(title)}</h2>
${body}
</section>
`;
}

module.exports = { fragment, escapeHtml };

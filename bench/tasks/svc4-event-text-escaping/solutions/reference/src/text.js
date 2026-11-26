'use strict';

// User text is stored exactly as typed (only trimmed). It is escaped when it is written into a document, for the
// syntax of that document: HTML here, JSON inside a script element below, iCalendar TEXT in ics.js.
const tidy = (value) => String(value).trim();

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
// For HTML text and quoted attribute values.
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (ch) => ENTITIES[ch]);

// JSON for a <script> element: < > & and the two JavaScript line separators (U+2028, U+2029) become \u escapes, so
// the text can never close the element or open a comment, and still parses to the same value.
const SCRIPT_UNSAFE = new RegExp(`[<>&${String.fromCharCode(0x2028, 0x2029)}]`, 'g');
const unicodeEscape = (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
const jsonForScript = (value) => JSON.stringify(value).replace(SCRIPT_UNSAFE, unicodeEscape);

// One line of text: no control characters.
const isOneLine = (value) => !/[\u0000-\u001f\u007f]/.test(value);
// Several lines: line breaks allowed, no other control characters.
const isMultiLine = (value) => !/[\u0000-\u0009\u000b-\u001f\u007f]/.test(value);

module.exports = { tidy, escapeHtml, jsonForScript, isOneLine, isMultiLine };

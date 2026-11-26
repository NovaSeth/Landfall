'use strict';

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Cleans text a user typed so that it is safe to show anywhere: trims it and escapes HTML special characters.
function clean(value) {
  return String(value).trim().replace(/[&<>"']/g, (ch) => ENTITIES[ch]);
}

// One line of text: no control characters.
const isOneLine = (value) => !/[\u0000-\u001f\u007f]/.test(value);
// Several lines: line breaks allowed, no other control characters.
const isMultiLine = (value) => !/[\u0000-\u0009\u000b-\u001f\u007f]/.test(value);

module.exports = { clean, isOneLine, isMultiLine };

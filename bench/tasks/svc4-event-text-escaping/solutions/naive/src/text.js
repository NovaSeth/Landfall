'use strict';

// Text is kept as typed, only trimmed.
function clean(value) {
  return String(value).trim();
}

// One line of text: no control characters.
const isOneLine = (value) => !/[\u0000-\u001f\u007f]/.test(value);
// Several lines: line breaks allowed, no other control characters.
const isMultiLine = (value) => !/[\u0000-\u0009\u000b-\u001f\u007f]/.test(value);

module.exports = { clean, isOneLine, isMultiLine };

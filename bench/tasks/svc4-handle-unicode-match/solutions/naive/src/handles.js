'use strict';

const RESERVED = new Set(['admin', 'administrator', 'moderator', 'mod', 'support', 'staff', 'system', 'root', 'clubhouse']);

// A handle: 1 to 20 characters, letters and digits of any script, combining marks, ".", "_" and "-", starting with
// a letter or a digit.
const HANDLE = /^[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}._-]*$/u;
const isHandle = (value) => typeof value === 'string' && value.normalize('NFC').length >= 1 && value.normalize('NFC').length <= 20 && HANDLE.test(value.normalize('NFC'));

// What a handle is looked up by. Case does not matter, and neither does the Unicode normalization form.
const handleKey = (handle) => handle.normalize('NFC').toLowerCase();

const isReserved = (handle) => RESERVED.has(handleKey(handle));

// The handles mentioned in a text: "@" and the longest run of handle characters, trailing ".", "_" and "-" dropped.
function mentionedHandles(text) {
  const found = [];
  for (const match of text.matchAll(/@([\p{L}\p{M}\p{Nd}._-]+)/gu)) {
    const handle = match[1].replace(/[._-]+$/, '');
    if (handle) found.push(handle);
  }
  return found;
}

module.exports = { isHandle, handleKey, isReserved, mentionedHandles, RESERVED };

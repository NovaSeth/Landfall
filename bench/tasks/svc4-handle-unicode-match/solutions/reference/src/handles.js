'use strict';

const RESERVED = new Set(['admin', 'administrator', 'moderator', 'mod', 'support', 'staff', 'system', 'root', 'clubhouse']);

// A handle: 1 to 20 characters, letters and digits of any script, combining marks, ".", "_" and "-", starting with
// a letter or a digit.
const HANDLE = /^[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}._-]*$/u;
// Characters that render as nothing (zero-width space and joiners, soft hyphen, bidi controls, the combining
// grapheme joiner, variation selectors, ...): a handle with them looks like another handle.
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/u;
const MAX_INPUT = 200;

// The form a handle is compared in: compatibility forms folded (fullwidth letters, ligatures, ...), lower case,
// and normalized again because lower-casing can leave a string unnormalized. "Zo\u00eb", "Zoe" + U+0308, "ZO\u00cb" and
// "\uff3a\uff4f\u00eb" are one handle.
const handleKey = (handle) => String(handle).normalize('NFKC').toLowerCase().normalize('NFKC');

// The form a handle is shown in: as the member typed it, in the usual composed form.
const displayForm = (handle) => String(handle).normalize('NFC');

// A new handle is checked in the form it is compared in, so that no folding step can turn an accepted handle into
// something the rules forbid (or into a reserved one).
function isHandle(value) {
  if (typeof value !== 'string' || value.length > MAX_INPUT || INVISIBLE.test(value)) return false;
  const shown = displayForm(value);
  const key = handleKey(value);
  return [shown, key].every((form) => form.length >= 1 && form.length <= 20 && HANDLE.test(form));
}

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

module.exports = { isHandle, handleKey, displayForm, isReserved, mentionedHandles, RESERVED, MAX_INPUT };

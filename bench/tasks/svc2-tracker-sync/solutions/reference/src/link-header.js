'use strict';

// A parser for the Link header field of RFC 8288 (section 3): link-values separated by commas, each a <URI-Reference>
// followed by ";"-separated parameters whose values are tokens or quoted strings. Commas inside <...> or inside
// quotes do not separate values. Parameter names and relation types are case-insensitive; "rel" may hold several
// relation types separated by spaces, and only the first "rel" of a link-value counts (section 3.3).
const TCHAR = /[!#$%&'*+\-.^_`|~0-9A-Za-z]/;

function parseLinkHeader(value) {
  const s = String(value ?? '');
  const links = [];
  let i = 0;
  const space = () => {
    while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i += 1;
  };
  const token = () => {
    const start = i;
    while (i < s.length && TCHAR.test(s[i])) i += 1;
    return s.slice(start, i);
  };
  const quoted = () => {
    let out = '';
    i += 1; // opening quote
    while (i < s.length && s[i] !== '"') {
      if (s[i] === '\\' && i + 1 < s.length) i += 1;
      out += s[i];
      i += 1;
    }
    i += 1; // closing quote
    return out;
  };
  // Skips the rest of a malformed link-value, up to the next comma outside quotes.
  const skipValue = () => {
    while (i < s.length && s[i] !== ',') {
      if (s[i] === '"') quoted();
      else i += 1;
    }
  };

  while (i < s.length) {
    space();
    if (s[i] === ',') {
      i += 1;
      continue;
    }
    if (s[i] !== '<') {
      skipValue();
      continue;
    }
    const end = s.indexOf('>', i);
    if (end < 0) break;
    const target = s.slice(i + 1, end).trim();
    i = end + 1;
    const params = new Map();
    for (;;) {
      space();
      if (s[i] !== ';') break;
      i += 1;
      space();
      const name = token().toLowerCase();
      space();
      let val = '';
      if (s[i] === '=') {
        i += 1;
        space();
        val = s[i] === '"' ? quoted() : token();
      }
      if (!name) break;
      if (!params.has(name)) params.set(name, val);
    }
    skipValue();
    const rels = (params.get('rel') ?? '').toLowerCase().split(/[ \t]+/).filter(Boolean);
    links.push({ target, rels });
  }
  return links;
}

// The absolute URL of the first link with relation type "next", resolved against the request URL, or null.
function nextLink(header, base) {
  if (header === undefined || header === null) return null;
  const value = Array.isArray(header) ? header.join(', ') : String(header);
  const link = parseLinkHeader(value).find((l) => l.rels.includes('next'));
  if (!link) return null;
  try {
    return new URL(link.target, base).href;
  } catch {
    return null;
  }
}

module.exports = { parseLinkHeader, nextLink };

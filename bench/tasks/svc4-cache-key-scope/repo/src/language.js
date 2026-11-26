'use strict';

const LANGUAGES = ['en', 'pl', 'de'];

// The first supported language of an Accept-Language header, by descending q (ties keep their order), or null.
function fromAcceptLanguage(header) {
  if (typeof header !== 'string' || header.length > 1000) return null;
  const ranges = header.split(',').map((part, index) => {
    const [range, ...params] = part.trim().split(';').map((s) => s.trim());
    let q = 1;
    for (const p of params) {
      const m = /^q=([01](?:\.\d{0,3})?)$/i.exec(p);
      if (m) q = Number(m[1]);
    }
    return { range: range.toLowerCase(), q, index };
  }).filter((r) => r.range && r.q > 0);
  ranges.sort((a, b) => b.q - a.q || a.index - b.index);
  for (const { range } of ranges) {
    if (range === '*') return 'en';
    const primary = range.split('-', 1)[0];
    if (LANGUAGES.includes(primary)) return primary;
  }
  return null;
}

// The language of a response (docs/spec.md, "Language"). Returns { lang } or { error }.
function chooseLanguage({ query, member, acceptLanguage }) {
  if (query !== null && query !== undefined) return LANGUAGES.includes(query) ? { lang: query } : { error: 'lang must be en, pl or de' };
  if (member && LANGUAGES.includes(member.lang)) return { lang: member.lang };
  return { lang: fromAcceptLanguage(acceptLanguage) ?? 'en' };
}

module.exports = { LANGUAGES, chooseLanguage, fromAcceptLanguage };

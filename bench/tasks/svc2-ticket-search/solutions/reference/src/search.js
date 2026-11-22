'use strict';
// The search side of the help desk: terms, query parsing, matching, scoring, snippets, facets and suggestions.
// Everything here works on tickets the caller may read and on the fields the caller may see; the server decides both.

const TERM = /[\p{L}\p{M}\p{N}]+/gu;
const QUERY_TERM = /[\p{L}\p{M}\p{N}*]+/gu;
const FILTERS = new Set(['status', 'priority', 'tag', 'assignee']);
const SNIPPET_CHARS = 160;
const SNIPPET_LEAD = 40;

// Canonically equivalent text (NFC and NFD) and different case compare equal after this.
function normalize(text) {
  return text.normalize('NFC').toLowerCase().normalize('NFC');
}

// The terms of a text, with where each one starts and ends in the text.
function tokens(text) {
  return [...String(text).matchAll(TERM)].map((m) => ({ term: normalize(m[0]), start: m.index, end: m.index + m[0].length }));
}

function terms(text) {
  return tokens(text).map((t) => t.term);
}

// Glob match of a pattern where * stands for any run of characters, by code point. One backtracking point at a
// time (the last *), so the work is at most pattern length x term length, whatever the pattern.
function globMatch(pattern, term) {
  const p = Array.from(pattern);
  const t = Array.from(term);
  let i = 0;
  let j = 0;
  let star = -1;
  let resume = 0;
  while (j < t.length) {
    if (i < p.length && p[i] === '*') {
      star = i;
      i += 1;
      resume = j;
    } else if (i < p.length && p[i] === t[j]) {
      i += 1;
      j += 1;
    } else if (star >= 0) {
      i = star + 1;
      resume += 1;
      j = resume;
    } else {
      return false;
    }
  }
  while (i < p.length && p[i] === '*') i += 1;
  return i === p.length;
}

// A matcher for one query term: exact for a plain term, glob for one with *.
function termMatcher(raw) {
  const term = normalize(raw);
  if (!term.includes('*')) return (candidate) => candidate === term;
  const pattern = term.replace(/\*+/g, '*');
  const cache = new Map();
  return (candidate) => {
    if (!cache.has(candidate)) cache.set(candidate, globMatch(pattern, candidate));
    return cache.get(candidate);
  };
}

// Parses a query into elements { negate, kind: 'word' | 'phrase' | 'filter', ... }. Never throws.
function parseQuery(q) {
  const elements = [];
  let i = 0;
  const space = (c) => /\s/u.test(c);
  while (i < q.length) {
    if (space(q[i])) { i += 1; continue; }
    let negate = false;
    if (q[i] === '-' && i + 1 < q.length && !space(q[i + 1])) { negate = true; i += 1; }
    if (q[i] === '"') {
      const close = q.indexOf('"', i + 1);
      const text = q.slice(i + 1, close < 0 ? q.length : close);
      i = close < 0 ? q.length : close + 1;
      const words = terms(text);
      if (words.length) elements.push({ negate, kind: 'phrase', terms: words });
      continue;
    }
    let end = i;
    while (end < q.length && !space(q[end]) && q[end] !== '"') end += 1;
    const word = q.slice(i, end);
    i = end;
    const colon = word.indexOf(':');
    if (colon > 0 && FILTERS.has(word.slice(0, colon)) && colon < word.length - 1) {
      elements.push({ negate, kind: 'filter', field: word.slice(0, colon), value: word.slice(colon + 1) });
      continue;
    }
    const parts = word.match(QUERY_TERM) ?? [];
    if (parts.length) elements.push({ negate, kind: 'word', terms: parts.map(termMatcher) });
  }
  return elements;
}

// The searchable view of a ticket for one caller: its term lists per field. The internal note is searchable only
// for callers who may see it.
function view(ticket, withNote) {
  return {
    ticket,
    subject: terms(ticket.subject),
    body: terms(ticket.body),
    note: withNote ? terms(ticket.internalNote ?? '') : [],
  };
}

const count = (list, match) => list.reduce((n, term) => n + (match(term) ? 1 : 0), 0);

function phraseCount(list, phrase) {
  let n = 0;
  for (let i = 0; i + phrase.length <= list.length; i += 1) {
    if (phrase.every((term, k) => list[i + k] === term)) n += 1;
  }
  return n;
}

function filterMatches(ticket, { field, value }) {
  if (field === 'tag') return ticket.tags.includes(value);
  return ticket[field] === value;
}

// Score of a view for the positive elements, or -1 when it does not match the query.
function scoreOf(v, elements) {
  let score = 0;
  for (const el of elements) {
    let hit;
    let points = 0;
    if (el.kind === 'filter') {
      hit = filterMatches(v.ticket, el);
    } else if (el.kind === 'phrase') {
      const s = phraseCount(v.subject, el.terms);
      const rest = phraseCount(v.body, el.terms) + phraseCount(v.note, el.terms);
      hit = s + rest > 0;
      points = 2 * s + rest;
    } else {
      hit = true;
      for (const match of el.terms) {
        const s = count(v.subject, match);
        const rest = count(v.body, match) + count(v.note, match);
        if (s + rest === 0) hit = false;
        points += 2 * s + rest;
      }
    }
    if (el.negate ? hit : !hit) return -1;
    if (!el.negate) score += points;
  }
  return score;
}

const HTML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => HTML[c]);

// Does not start or end a slice inside a surrogate pair.
function safeIndex(text, i) {
  const code = text.charCodeAt(i);
  return i > 0 && i < text.length && code >= 0xdc00 && code <= 0xdfff ? i + 1 : i;
}

// The snippet: a window of at most 160 characters of the body, escaped first, then the service's own <mark> tags
// put around the matched terms that lie wholly inside the window.
function snippet(body, elements) {
  const matchers = [];
  for (const el of elements) {
    if (el.negate) continue;
    if (el.kind === 'word') matchers.push(...el.terms);
    if (el.kind === 'phrase') for (const term of el.terms) matchers.push((t) => t === term);
  }
  const marked = tokens(body).filter((t) => matchers.some((match) => match(t.term)));
  let start = 0;
  let end = body.length;
  if (body.length > SNIPPET_CHARS) {
    const first = marked.length ? marked[0].start : 0;
    start = safeIndex(body, Math.max(0, Math.min(first - SNIPPET_LEAD, body.length - SNIPPET_CHARS)));
    end = start + SNIPPET_CHARS;
    if (end < body.length && safeIndex(body, end) !== end) end -= 1;
  }
  let html = '';
  let at = start;
  for (const t of marked) {
    if (t.start < start || t.end > end) continue;
    html += `${escapeHtml(body.slice(at, t.start))}<mark>${escapeHtml(body.slice(t.start, t.end))}</mark>`;
    at = t.end;
  }
  return html + escapeHtml(body.slice(at, end));
}

// Counts by key in a Map, returned as a plain object for JSON: Object.fromEntries defines own properties, so tag
// names such as __proto__ or constructor are counted like any other.
function tally(keys) {
  const counts = new Map();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return Object.fromEntries(counts);
}

// Runs a query over the tickets the caller may read. readable: the tickets; withNote: whether the caller may see
// internal notes. Returns { total, hits, facets } with hits for the requested page.
function search(readable, withNote, q, { page, size }) {
  const elements = parseQuery(q);
  if (!elements.some((el) => !el.negate)) return { total: 0, hits: [], facets: { status: {}, tags: {} } };
  const matches = [];
  for (const ticket of readable) {
    const score = scoreOf(view(ticket, withNote), elements);
    if (score >= 0) matches.push({ ticket, score });
  }
  matches.sort((a, b) => b.score - a.score || (a.ticket.updatedAt < b.ticket.updatedAt ? 1 : a.ticket.updatedAt > b.ticket.updatedAt ? -1 : 0) || (a.ticket.id < b.ticket.id ? -1 : 1));
  const hits = matches.slice((page - 1) * size, page * size).map(({ ticket, score }) => ({
    id: ticket.id,
    subject: ticket.subject,
    snippet: snippet(ticket.body, elements),
    score,
  }));
  return {
    total: matches.length,
    hits,
    facets: {
      status: tally(matches.map((m) => m.ticket.status)),
      tags: tally(matches.flatMap((m) => m.ticket.tags)),
    },
  };
}

// Up to 10 terms that start with the prefix, from the tickets the caller may read and the fields the caller may see,
// the term found in the most tickets first.
function suggest(readable, withNote, prefix) {
  const wanted = normalize(prefix);
  const tickets = new Map();
  for (const ticket of readable) {
    const v = view(ticket, withNote);
    for (const term of new Set([...v.subject, ...v.body, ...v.note])) {
      if (term.startsWith(wanted)) tickets.set(term, (tickets.get(term) ?? 0) + 1);
    }
  }
  return [...tickets]
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, 10)
    .map(([term]) => term);
}

module.exports = { normalize, terms, globMatch, parseQuery, snippet, search, suggest, escapeHtml };

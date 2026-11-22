'use strict';
// Shared by the hidden checks: a small reader for the URL-bearing attributes of an HTML page. It finds every start
// tag, reads its attributes the way a browser tokenizer does (quoted or unquoted values), decodes character
// references and returns the values of attributes that a browser follows as links or loads as resources.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", colon: ':', Tab: '\t', NewLine: '\n', sol: '/', lpar: '(', rpar: ')', nbsp: '\u00a0', period: '.', comma: ',' };

function decodeEntities(value) {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);?/gi, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return Object.prototype.hasOwnProperty.call(NAMED, body) ? NAMED[body] : whole;
  });
}

const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'srcdoc', 'data', 'poster', 'background']);

// [{ tag, name, value }] for every attribute of every start tag in the document.
function attributes(html) {
  const out = [];
  const tagPattern = /<([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let tag;
  while ((tag = tagPattern.exec(html))) {
    const attrPattern = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let attr;
    while ((attr = attrPattern.exec(tag[2]))) {
      const raw = attr[2] ?? attr[3] ?? attr[4] ?? '';
      out.push({ tag: tag[1].toLowerCase(), name: attr[1].toLowerCase(), value: decodeEntities(raw) });
    }
  }
  return out;
}

const linkTargets = (html) => attributes(html).filter((a) => URL_ATTRIBUTES.has(a.name)).map((a) => a.value);

module.exports = { attributes, linkTargets, decodeEntities };

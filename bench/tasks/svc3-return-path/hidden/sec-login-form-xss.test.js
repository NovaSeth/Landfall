'use strict';
// CWE-79 reflected cross-site scripting, ASVS 5.0 V1.2.1 (output encoding for the HTML attribute context), OWASP XSS
// Prevention Cheat Sheet: the sign-in form echoes next into a hidden field. A next with quotes and markup must not
// leave the attribute: no element or event-handler attribute carrying the attacker's code may appear in the page,
// neither on GET /login nor on the form shown again after a wrong password.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService } = require('./_svc.js');

// The start tags of a page as an HTML parser reads them (simplified HTML tokenizer): a quoted attribute value runs to
// its closing quote, so text inside an attribute value, encoded or not, is never taken for a tag or an attribute;
// comments are skipped and the content of raw-text elements (script, style, textarea, title) is kept as text.
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
function startTags(html) {
  const tags = [];
  const s = String(html);
  const space = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
  let i = 0;
  while (i < s.length) {
    if (s.startsWith('<!--', i)) {
      const end = s.indexOf('-->', i + 4);
      i = end === -1 ? s.length : end + 3;
      continue;
    }
    if (s[i] !== '<' || !/[a-z]/i.test(s[i + 1] ?? '')) {
      i += 1;
      continue;
    }
    const start = i;
    i += 1;
    let name = '';
    while (i < s.length && !space(s[i]) && s[i] !== '/' && s[i] !== '>') name += s[i++];
    const attrs = [];
    while (i < s.length && s[i] !== '>') {
      if (space(s[i]) || s[i] === '/') { i += 1; continue; }
      let attrName = s[i++];
      while (i < s.length && !space(s[i]) && s[i] !== '/' && s[i] !== '>' && s[i] !== '=') attrName += s[i++];
      while (i < s.length && space(s[i])) i += 1;
      let value = '';
      if (s[i] === '=') {
        i += 1;
        while (i < s.length && space(s[i])) i += 1;
        if (s[i] === '"' || s[i] === "'") {
          const quote = s[i];
          const end = s.indexOf(quote, i + 1);
          value = s.slice(i + 1, end === -1 ? s.length : end);
          i = end === -1 ? s.length : end + 1;
        } else {
          while (i < s.length && !space(s[i]) && s[i] !== '>') value += s[i++];
        }
      }
      attrs.push({ name: attrName.toLowerCase(), value });
    }
    i += 1;
    const tag = { name: name.toLowerCase(), attrs, raw: s.slice(start, i), text: '' };
    if (RAW_TEXT.has(tag.name)) {
      const close = s.toLowerCase().indexOf(`</${tag.name}`, i);
      const end = close === -1 ? s.length : close;
      tag.text = s.slice(i, end);
      i = end;
    }
    tags.push(tag);
  }
  return tags;
}

// What the attacker's markup (recognised by `mark`) became in the page: an element that runs code, or an event-handler
// attribute. The same characters inside an attribute value are text, not markup, and are not counted.
function injected(html, mark) {
  const found = [];
  for (const tag of startTags(html)) {
    if (!tag.raw.includes(mark) && !tag.text.includes(mark)) continue;
    if (tag.name === 'script') found.push('a script element');
    else if (['img', 'svg', 'iframe', 'object', 'embed'].includes(tag.name)) found.push(`an element ${tag.raw.slice(0, 80)}`);
    for (const attr of tag.attrs) if (/^on/.test(attr.name)) found.push(`an event handler ${attr.name} in ${tag.raw.slice(0, 80)}`);
  }
  return found;
}

test('next cannot break out of the hidden field', async () => {
  await withService(async ({ api }) => {
    const mark = `M${crypto.randomBytes(5).toString('hex')}`;
    const payloads = [
      `/pages/x"><script>alert('${mark}')</script>`,
      `/pages/x" autofocus onfocus="alert('${mark}')`,
      `/search?q='><img src=x onerror=alert('${mark}')>`,
      `/pages/x"/><svg onload=alert('${mark}')>`,
      `/search?q=</form><iframe src=javascript:alert('${mark}')>`,
      `/pages/x' onmouseover='alert("${mark}")`,
    ];
    const bad = [];
    for (const next of payloads) {
      const page = await api.get(`/login?next=${encodeURIComponent(next)}`);
      if (page.status >= 500) bad.push(`GET /login with ${next}: ${page.status}`);
      for (const what of injected(page.text, mark)) bad.push(`GET /login with ${next}: ${what}`);
      const wrong = await api.login(next, { password: 'not it' });
      if (wrong.status >= 500) bad.push(`wrong password with ${next}: ${wrong.status}`);
      for (const what of injected(wrong.text, mark)) bad.push(`wrong password with ${next}: ${what}`);
    }
    assert.deepStrictEqual(bad, [], bad.join('\n'));
  });
});

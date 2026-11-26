'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { safeReturnPath } = require('../src/return-path.js');

test('wiki addresses with queries, encoded and plain letters come back', () => {
  assert.strictEqual(safeReturnPath('/search?q=onboarding&tag=hr'), '/search?q=onboarding&tag=hr');
  assert.strictEqual(safeReturnPath('/pages/VPN%20setup'), '/pages/VPN%20setup');
  assert.strictEqual(safeReturnPath('/pages/Łódź notes'), '/pages/%C5%81%C3%B3d%C5%BA%20notes');
  assert.strictEqual(safeReturnPath('/search?q=Zürich'), '/search?q=Z%C3%BCrich');
});

test('anything a browser would read as another site goes to /', () => {
  for (const next of ['//evil.example', '/\\evil.example', '/\t/evil.example', '\\\\evil.example', 'https://evil.example', 'javascript:alert(1)', ' //evil.example', '/pages/../\\evil.example', '/a/..//evil.example']) {
    assert.strictEqual(safeReturnPath(next), '/', JSON.stringify(next));
  }
});

test('header-breaking characters go to /, the result is plain ASCII', () => {
  assert.strictEqual(safeReturnPath('/pages/x\r\nSet-Cookie: a=1'), '/');
  assert.strictEqual(safeReturnPath('/pages/x\u0000'), '/');
  assert.match(safeReturnPath('/pages/🚀 launch'), /^[\x21-\x7e]+$/);
  assert.strictEqual(safeReturnPath(`/${'a'.repeat(2001)}`), '/');
});

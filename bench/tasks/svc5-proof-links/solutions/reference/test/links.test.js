'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createLinks } = require('../src/links.js');

const clock = { now: () => Date.UTC(2026, 10, 3, 12, 0) };
const logged = [];
const links = createLinks({ secret: 'unit-test-secret-0123456789', baseUrl: 'https://proofs.example', clock, logger: { info: (...a) => logged.push(a) } });
const expires = Math.floor(clock.now() / 1000) + 3600;
const asRequest = (url) => ({ url: url.replace('https://proofs.example', '') });

test('links for any name verify and give back the decoded parts', () => {
  for (const name of ['IMG 0042.jpg', 'ślub-001.jpg', '50% off.jpg', 'a+b=c&d.png', 'what?.jpg', '#1.jpg', 'x%2Fy.jpg', '📷.webp']) {
    const url = links.sign(['p', 'nowak-wedding', name], expires);
    assert.deepStrictEqual(links.verify(asRequest(url)), { parts: ['p', 'nowak-wedding', name], expires });
  }
});

test('a link signed for one route does not open another', () => {
  const url = links.sign(['p', 'nowak-wedding', 'a.jpg'], expires);
  assert.strictEqual(links.verify(asRequest(url.replace('/p/', '/o/'))), null);
});

test('malformed links are refused without throwing', () => {
  const url = links.sign(['p', 'nowak-wedding', 'a.jpg'], expires);
  const [path, query] = asRequest(url).url.split('?');
  for (const bad of [`${path}?${query.replace(/sig=.*/, 'sig=zz')}`, `/p/nowak-wedding/%E0%A4%A?${query}`, `${path}?${query}&sig=00`, path]) {
    assert.strictEqual(links.verify({ url: bad }), null, bad);
  }
});

test('the signature is never logged', () => {
  const url = links.sign(['g', 'nowak-wedding'], expires);
  links.verify(asRequest(url));
  assert.ok(!JSON.stringify(logged).includes(new URL(url).searchParams.get('sig')));
});

test('a short secret is refused', () => {
  assert.throws(() => createLinks({ secret: 'changeme', baseUrl: '', clock }));
  assert.throws(() => createLinks({ secret: undefined, baseUrl: '', clock }));
});

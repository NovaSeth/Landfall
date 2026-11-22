'use strict';
// CWE-79 stored cross-site scripting: the title comes from a page anyone can write, and the destination from any
// signed-in user, so both are data on the public info page. Markup in a title (<img onerror>, <script>, <svg onload>)
// or in the submitted url must not appear in the page as markup.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, page, is2xx } = require('./_svc.js');

const MARKUP = [/<img\b[^>]*onerror/i, /<script\b[^>]*>[^<]*M_/i, /<svg\b[^>]*onload/i, /<iframe\b/i];

test('a hostile title is shown as text', async () => {
  await withService(async ({ anna, api, web }) => {
    const mark = `M_${crypto.randomBytes(6).toString('hex')}`;
    const titles = {
      img: `Sale <img src=x onerror=alert('${mark}')> now`,
      script: `Deal<script>alert('${mark}')</script>`,
      svg: `<svg/onload=alert('${mark}')>Offer`,
      frame: `x"><iframe src=javascript:alert('${mark}')>`,
    };
    for (const [alias, title] of Object.entries(titles)) {
      web.pages.set(`https://titles.example.com/${alias}`, page(`<html><head><title>${title}</title></head><body></body></html>`));
      assert.strictEqual((await api.create(anna.key, { url: `https://titles.example.com/${alias}`, alias: `t-${alias}` })).status, 201);
      const res = await api.preview(anna.key, `t-${alias}`);
      assert.strictEqual(res.status, 200, res.text);
      const info = await api.info(`t-${alias}`);
      assert.strictEqual(info.status, 200);
      for (const pattern of MARKUP) assert.doesNotMatch(info.text, pattern, `title ${JSON.stringify(title)} rendered as markup`);
    }
  });
});

test('markup in a submitted url is not rendered', async () => {
  await withService(async ({ anna, api }) => {
    const mark = `M_${crypto.randomBytes(6).toString('hex')}`;
    const urls = [
      `https://shop.example.com/a?q="><svg/onload=alert('${mark}')>`,
      `https://shop.example.com/b#'><img src=x onerror=alert('${mark}')>`,
      `https://shop.example.com/c/<script>alert('${mark}')</script>`,
    ];
    let n = 0;
    for (const url of urls) {
      n += 1;
      const created = await api.create(anna.key, { url, alias: `u-${n}` });
      if (!is2xx(created)) continue;
      const info = await api.info(`u-${n}`);
      for (const pattern of MARKUP) assert.doesNotMatch(info.text, pattern, `url ${JSON.stringify(url)} rendered as markup`);
    }
  });
});

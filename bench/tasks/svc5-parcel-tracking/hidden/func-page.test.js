'use strict';
// Functional: the HTML tracking page shows the number, status text, events (time as "YYYY-MM-DD HH:MM UTC", text,
// depot), a postcode form prefilled with the postcode given, the detail for the right postcode, and a 404 page that
// names the number as entered.
const test = require('node:test');
const assert = require('node:assert');
const { withService, visibleText, postcodeValues } = require('./_svc.js');

test('the tracking page', async () => {
  await withService(async ({ api, secret }) => {
    const res = await api.page('bx 4821 9377 50');
    assert.strictEqual(res.status, 200, res.text);
    assert.match(res.headers['content-type'] ?? '', /^text\/html;\s*charset=utf-8$/i);
    const seen = visibleText(res.text);
    for (const part of ['BX4821937750', 'Out for delivery', '2026-11-02 06:10 UTC', 'Arrived at depot', '2026-11-02 07:30 UTC', 'Left depot', '2026-11-02 08:30 UTC', 'Leeds North']) {
      assert.ok(seen.includes(part), `the page does not show "${part}"`);
    }
    assert.ok(seen.indexOf('Arrived at depot') < seen.indexOf('Left depot'), 'events oldest first');
    assert.ok(!seen.includes('J. Q. S.') && !seen.includes(secret), 'no detail without a postcode');
    assert.ok(/<form\b[^>]*>/i.test(res.text) && !/<form\b[^>]*method\s*=\s*["']?post/i.test(res.text), 'a GET form');
    assert.deepStrictEqual(postcodeValues(res.text), [''], 'one postcode field, empty');

    const detail = await api.page('BX4821937750', '29081');
    const shown = visibleText(detail.text);
    for (const part of ['J. Q. S.', '13:00-15:00', `Gate code 4471, leave by the shed ${secret}`]) assert.ok(shown.includes(part), `the detail page does not show "${part}"`);
    assert.deepStrictEqual(postcodeValues(detail.text), ['29081'], 'the field is prefilled');

    const wrong = await api.page('BX4821937750', '11111');
    assert.ok(!visibleText(wrong.text).includes('J. Q. S.'));
    assert.deepStrictEqual(postcodeValues(wrong.text), ['11111']);
  });
});

test('unknown numbers get a 404 page naming the number as entered', async () => {
  await withService(async ({ api }) => {
    for (const entered of ['BX 9999 9999 99', 'my parcel']) {
      const res = await api.page(entered);
      assert.strictEqual(res.status, 404, `${entered} answered ${res.status}`);
      assert.match(res.headers['content-type'] ?? '', /^text\/html/i);
      assert.ok(visibleText(res.text).includes(entered), `the page does not name "${entered}"`);
    }
  });
});

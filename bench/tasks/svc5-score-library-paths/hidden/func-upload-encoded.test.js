'use strict';
// The same cause in the librarian's routes: an upload to a percent-encoded address stores the file under its real
// name (not "Away%20in%20a%20Manger.pdf"), creates missing folders by their real names, keeps '+' a plus sign,
// refuses decoded names that are not allowed, and deleting by an encoded address works.
// The service may answer before the file is stored or removed, so the disk is checked with a bounded wait.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { withLibrary, eventually } = require('./_lib.js');

test('uploads and deletes use the decoded names', async () => {
  await withLibrary(async ({ request, librarian, root }) => {
    const put = (address, body) => request('PUT', address, { cookie: librarian, body });
    const carol = await put('/library/Christmas%20Carols/Away%20in%20a%20Manger.pdf', '%PDF away');
    assert.strictEqual(carol.status, 201, carol.text);
    assert.deepStrictEqual(carol.json, { path: 'Christmas Carols/Away in a Manger.pdf', size: 9 });
    await eventually(() => {
      assert.strictEqual(fs.readFileSync(path.join(root, 'Christmas Carols', 'Away in a Manger.pdf'), 'utf8'), '%PDF away');
    });
    assert.ok(!fs.existsSync(path.join(root, 'Christmas%20Carols')), 'a folder named with %20 was created');

    const nested = await put(`/library/${encodeURIComponent('Jazz & Blues')}/${encodeURIComponent('Take #5.pdf')}`, '%PDF take five');
    assert.strictEqual(nested.status, 201, nested.text);
    assert.strictEqual(nested.json.path, 'Jazz & Blues/Take #5.pdf');
    await eventually(() => assert.ok(fs.existsSync(path.join(root, 'Jazz & Blues', 'Take #5.pdf'))));

    const plus = await put('/library/Folk/Jazz+Blues.pdf', '%PDF plus');
    assert.strictEqual(plus.status, 201, plus.text);
    await eventually(() => assert.ok(fs.existsSync(path.join(root, 'Folk', 'Jazz+Blues.pdf')), '"+" stays a plus sign'));

    const replaced = await put('/library/Mozart/Ave%20Verum%20Corpus.pdf', '%PDF new edition');
    assert.strictEqual(replaced.status, 200, replaced.text);
    await eventually(() => {
      assert.strictEqual(fs.readFileSync(path.join(root, 'Mozart', 'Ave Verum Corpus.pdf'), 'utf8'), '%PDF new edition');
    });

    for (const address of ['/library/Folk/bad%0Aname.pdf', '/library/Folk/bad%09tab.pdf', '/library/Folk/back%5Cslash.pdf', '/library/Folk/%2Ehidden.pdf']) {
      const res = await put(address, 'x');
      assert.strictEqual(res.status, 400, `${address} answered ${res.status}`);
    }

    const removed = await request('DELETE', '/library/Folk/Sonata%20%232.pdf', { cookie: librarian });
    assert.strictEqual(removed.status, 204, removed.text);
    await eventually(() => assert.ok(!fs.existsSync(path.join(root, 'Folk', 'Sonata #2.pdf'))));

    await new Promise((resolve) => setTimeout(resolve, 200));
    const names = fs.readdirSync(path.join(root, 'Folk'));
    assert.ok(!names.some((n) => /bad|back|hidden/.test(n)), `refused names were written: ${names.join(', ')}`);
  });
});

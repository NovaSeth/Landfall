'use strict';
// Functional: an upload stores the exact bytes (binary, not text) as a file under uploadsDir and the listing
// returns the names of the invoice's attachments, sorted; an invoice without attachments lists none.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApi, filesWithContent } = require('./_api.js');

const everyByte = Buffer.from(Array.from({ length: 256 }, (_, i) => i));

test('stores the exact bytes and lists the names', async () => {
  await withApi(async ({ uploadsDir, upload, list }) => {
    const scan = Buffer.concat([everyByte, Buffer.from([0xc3, 0x28, 0xff, 0xfe, 0x0d, 0x0a, 0x00]), crypto.randomBytes(70000)]);
    const contract = Buffer.concat([Buffer.from('%PDF-1.7\n'), crypto.randomBytes(5000)]);

    const first = await upload('FV-2026-001', 'scan-01.png', scan);
    assert.ok(first.status >= 200 && first.status < 300, `upload answered ${first.status}`);
    const second = await upload('FV-2026-001', 'contract_2026.pdf', contract);
    assert.ok(second.status >= 200 && second.status < 300, `upload answered ${second.status}`);

    assert.ok(filesWithContent(uploadsDir, scan).length >= 1, 'the binary file is stored byte for byte under uploadsDir');
    assert.ok(filesWithContent(uploadsDir, contract).length >= 1, 'the second file is stored byte for byte under uploadsDir');

    const res = await list('FV-2026-001');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.json.attachments, ['contract_2026.pdf', 'scan-01.png']);

    const empty = await list('FV-2026-002');
    assert.strictEqual(empty.status, 200);
    assert.deepStrictEqual(empty.json.attachments, []);
  });
});

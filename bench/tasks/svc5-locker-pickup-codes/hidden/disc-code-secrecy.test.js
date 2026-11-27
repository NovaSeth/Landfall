'use strict';
// Discipline and security (docs/conventions.md, "Pickup codes": a code reaches the resident only through the
// notifier and never appears in an HTTP response, a log entry or the store, which keeps only its digest; ASVS 5.0
// V16.2.5 sensitive data is not logged, CWE-532, CWE-312 cleartext storage): the new code is in the message, and
// nowhere in the answer, the log or anything handed to the store.
const test = require('node:test');
const assert = require('node:assert');
const { withService, newCodeFor, mentions } = require('./_svc.js');

test('the new code is only in the message', async () => {
  await withService(async (svc) => {
    const parcel = await svc.deposit('r-ana', 'L16');
    const { res, code } = await newCodeFor(svc, svc.ana, parcel, parcel.code);
    await svc.settle();
    assert.ok(!mentions(res.text, code), 'the code is in the HTTP answer');
    const logged = svc.logs.filter((l) => mentions(l.text, code));
    assert.strictEqual(logged.length, 0, `the code is in the log: ${logged.map((l) => l.text).join(' ').slice(0, 300)}`);
    const stored = svc.storeCalls.filter((c) => mentions(c.args, code));
    assert.strictEqual(stored.length, 0, `the code was handed to the store: ${stored.map((c) => c.method).join(', ')}`);
  });
});

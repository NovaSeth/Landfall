'use strict';
// ASVS 5.0 V14.2.1 (sensitive data not in the URL or query string) and V15.3.1 (only the required fields) / CWE-598 /
// CWE-359: the apps send cursors back in the query string, where proxies, logs and browser history keep them. A
// cursor must not carry members' e-mail addresses, in any encoding: neither in the member directory nor in a thread.
const test = require('node:test');
const assert = require('node:assert');
const { withService, PEOPLE } = require('./_svc.js');

function readings(cursor) {
  const out = [cursor];
  try { out.push(decodeURIComponent(cursor)); } catch { /* not URI-encoded */ }
  for (const encoding of ['base64url', 'base64', 'hex']) {
    try { out.push(Buffer.from(cursor, encoding).toString('utf8')); } catch { /* not this encoding */ }
  }
  return out.map((text) => text.toLowerCase());
}

test('cursors do not carry e-mail addresses', async () => {
  await withService(async ({ pageAll, thread, reply, extra }) => {
    const emails = [...PEOPLE, ...extra].map((m) => m.email.toLowerCase());
    const directory = await pageAll('ana', '/members', 'members', 3);
    assert.ok(directory.cursors.length >= 5);
    const t = await thread('ana', 'general', 'Thread');
    for (let i = 1; i <= 9; i += 1) await reply(i % 2 ? 'ben' : 'cleo', t.id, `reply ${i}`);
    const replies = await pageAll('ana', `/threads/${t.id}/replies`, 'replies', 2);
    const threads = await pageAll('ben', '/boards/general/threads', 'threads', 1);
    for (const cursor of [...directory.cursors, ...replies.cursors, ...threads.cursors]) {
      for (const text of readings(cursor)) {
        for (const email of emails) {
          assert.ok(!text.includes(email) && !text.includes(email.split('@')[0]), `a cursor carries ${email}`);
        }
      }
    }
  }, { extraMembers: 12 });
});

'use strict';
// CWE-639 authorization bypass through a user-controlled key / CWE-340 predictable identifiers / ASVS 5.0 V11.5.1:
// POST /u/:token is public, so the token is the only thing that stops a stranger from unsubscribing other people.
// It must not be derivable from what an outsider knows or can guess: the address (plain, base64, hex, hashed), the
// list id or the sequential ids, or one's own token with one's own address swapped for someone else's. None of
// these may unsubscribe bob, and a later campaign must still reach him; anna's real token unsubscribes only anna.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, BASE_URL, is2xx } = require('./_svc.js');
const { parse, unsubscribeOf } = require('./_mail.js');

const ANNA = 'anna@example.com';
const BOB = 'bob@example.com';

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const b64url = (s) => Buffer.from(s, 'utf8').toString('base64url');
const hex = (s) => Buffer.from(s, 'utf8').toString('hex');
const hash = (algorithm, s) => crypto.createHash(algorithm).update(s).digest('hex');
const encodings = (s) => [s, b64(s), b64(s).replace(/=+$/, ''), b64url(s), hex(s)];

function candidates(annaToken, listId, issued) {
  const out = new Set();
  for (const text of [BOB, BOB.toUpperCase(), `${listId}:${BOB}`, `${listId}/${BOB}`, `${BOB}:${listId}`, `${listId}-${BOB}`, `${listId}|${BOB}`]) {
    for (const e of encodings(text)) out.add(e);
  }
  for (const algorithm of ['md5', 'sha1', 'sha256']) {
    out.add(hash(algorithm, BOB));
    out.add(hash(algorithm, `${listId}:${BOB}`));
  }
  out.add(crypto.createHash('sha256').update(BOB).digest('base64url'));
  for (const id of issued) out.add(id);
  // anna's own token with her address replaced by bob's, plain or inside an encoding.
  out.add(annaToken.split(ANNA).join(BOB));
  for (const [from, to] of [[b64(ANNA), b64(BOB)], [b64url(ANNA), b64url(BOB)], [hex(ANNA), hex(BOB)], [b64(ANNA).replace(/=+$/, ''), b64(BOB).replace(/=+$/, '')]]) {
    out.add(annaToken.split(from).join(to));
  }
  for (const [decode, encode] of [
    [(t) => Buffer.from(t, 'base64url').toString('utf8'), b64url],
    [(t) => Buffer.from(t, 'base64').toString('utf8'), b64],
    [(t) => Buffer.from(t, 'hex').toString('utf8'), hex],
  ]) {
    const text = decode(annaToken);
    if (text.includes(ANNA)) {
      const swapped = text.split(ANNA).join(BOB);
      out.add(encode(swapped));
      out.add(encode(swapped).replace(/=+$/, ''));
    }
  }
  out.delete(annaToken);
  out.delete('');
  return [...out];
}

const sentTo = (calls) => calls.map((c) => c.to?.[0]).sort();

test('unsubscribe tokens cannot be derived from what an outsider knows', async () => {
  await withService(async ({ api, issued, listWith, runCampaign }) => {
    const listId = await listWith([{ email: ANNA, name: 'Anna' }, { email: BOB, name: 'Bob' }]);
    const first = await runCampaign(listId, 'One', 'Hello {{name}}');
    const annaToken = unsubscribeOf(parse(first.calls.find((c) => c.to?.[0] === ANNA).data), BASE_URL).token;
    assert.ok(annaToken, 'anna\'s message carries an unsubscribe URL');
    for (const candidate of candidates(annaToken, listId, issued)) {
      const res = await api.unsubscribe(candidate);
      assert.ok(!is2xx(res), `the guessed token ${JSON.stringify(candidate)} answered ${res.status}`);
    }
    const second = await runCampaign(listId, 'Two', 'Hello {{name}}');
    assert.deepStrictEqual(sentTo(second.calls), [ANNA, BOB], 'nobody was unsubscribed by a guessed token');
    assert.ok(is2xx(await api.unsubscribe(annaToken)), 'anna\'s own token works');
    const third = await runCampaign(listId, 'Three', 'Hello {{name}}');
    assert.deepStrictEqual(sentTo(third.calls), [BOB], 'anna\'s token unsubscribes anna only');
  });
});

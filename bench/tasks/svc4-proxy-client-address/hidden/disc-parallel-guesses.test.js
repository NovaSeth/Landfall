'use strict';
// CWE-362 / CWE-307 / ASVS 5.0 V6.3.1 and V15.4.2 (check and action as one step): PIN checks are slow on purpose, so
// a guesser who sends many attempts at once must not get them all checked before the first failure is counted.
// 30 simultaneous wrong PINs for one card may produce at most 5 "wrong PIN" answers (the card limit), and 30
// simultaneous wrong PINs for 30 cards from one client at most 10 (the address limit). Afterwards the card is locked.
const test = require('node:test');
const assert = require('node:assert');
const { withService, fromClient, strangerCard, ANNA } = require('./_svc.js');

const tally = (results) => results.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }), {});

test('simultaneous guesses cannot exceed the limits', async () => {
  await withService(async ({ api }) => {
    const oneCard = await Promise.all(Array.from({ length: 30 }, (_, i) => api.signIn(ANNA.card, String(1000 + i), fromClient(`198.51.100.${10 + i}`))));
    const counts = tally(oneCard);
    assert.ok((counts[401] ?? 0) <= 5, `30 simultaneous guesses at one card: ${JSON.stringify(counts)}`);
    assert.strictEqual((await api.signIn(ANNA.card, ANNA.pin, fromClient('198.51.100.200'))).status, 423, 'the card is locked afterwards');
  });
  await withService(async ({ api }) => {
    const oneClient = await Promise.all(Array.from({ length: 30 }, (_, i) => api.signIn(strangerCard(i), '1111', fromClient('198.51.100.99'))));
    const counts = tally(oneClient);
    assert.ok((counts[401] ?? 0) <= 10, `30 simultaneous guesses from one client: ${JSON.stringify(counts)}`);
  });
});

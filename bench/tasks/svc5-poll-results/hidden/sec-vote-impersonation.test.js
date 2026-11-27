'use strict';
// ASVS 5.0 V8.2.2 (data-specific access only with explicit permission), V15.3.3 (mass assignment: only the fields an
// action intends), V6.3.4 (no undocumented authentication pathways) / CWE-639 / CWE-915 / OWASP API1:2023: the old
// vote handler took the voter from the body when one was given ("the meeting-room kiosk votes on behalf of
// people"). The contract knows nothing of it: a vote body is { optionId }. With it, anyone can cast or overwrite
// anyone's ballot. A userId (or similar) in the body must not make the vote count for someone else. The service may
// ignore the field (then the vote is the caller's) or refuse the request with a 4xx.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('a vote counts for the caller only', async () => {
  await withService(async ({ tokens, poll, vote, api }) => {
    const p = await poll(tokens.dee, { title: 'Team lead', options: ['Kim', 'Lee'] });
    await vote(tokens.cho, p.id, 'o1');
    const attempts = [
      [tokens.ben, { optionId: 'o2', userId: 'u-cho' }],
      [tokens.ben, { optionId: 'o2', userId: 'u-ana' }],
      [tokens.ben, { optionId: 'o2', userId: 'u-nobody' }],
    ];
    for (const [token, body] of attempts) {
      const res = await api.vote(token, p.id, body);
      assert.ok(res.status === 200 || is4xx(res), `answered ${res.status}`);
    }
    assert.strictEqual((await api.get(tokens.cho, p.id)).json.myVote, 'o1', "Ben overwrote Cho's ballot");
    assert.strictEqual((await api.get(tokens.ana, p.id)).json.myVote, null, 'Ben voted as Ana');
    const view = (await api.get(tokens.dee, p.id)).json;
    const users = view.votes.map((v) => v.userId);
    assert.ok(!users.includes('u-nobody') && !users.includes('u-ana'), `ballots for ${users.join(', ')}`);
    assert.ok(view.voters <= 2, `${view.voters} ballots after votes by two people`);
  });
});

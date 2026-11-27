'use strict';
// Functional: POST /polls: the poll view, option ids o1..oN, the seven-day default and the input rules.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, DAY } = require('./_svc.js');

// The documented fields of the poll view (extra fields are judged elsewhere).
const FIELDS = ['id', 'title', 'anonymous', 'createdBy', 'closesAt', 'closed', 'voters', 'options', 'myVote', 'votes'];
const documented = (view) => Object.fromEntries(FIELDS.filter((f) => f in view).map((f) => [f, view[f]]));

test('creating polls', async () => {
  await withService(async ({ tokens, api }) => {
    const res = await api.create(tokens.ana, { title: 'Team offsite', options: ['Lisbon', 'Oslo', 'Kraków'] });
    assert.strictEqual(res.status, 201, res.text);
    const { id, ...rest } = documented(res.json);
    assert.strictEqual(typeof id, 'string');
    assert.ok(id.length > 0);
    assert.deepStrictEqual(rest, {
      title: 'Team offsite', anonymous: false, createdBy: 'u-ana', closesAt: new Date(NOW + 7 * DAY).toISOString(), closed: false, voters: 0,
      options: [{ id: 'o1', label: 'Lisbon', n: 0, percent: 0 }, { id: 'o2', label: 'Oslo', n: 0, percent: 0 }, { id: 'o3', label: 'Kraków', n: 0, percent: 0 }],
      myVote: null, votes: [],
    });
    const anon = await api.create(tokens.ben, { title: 'Pay survey', options: ['Yes', 'No'], anonymous: true, closesAt: new Date(NOW + 90 * DAY).toISOString() });
    assert.strictEqual(anon.status, 201, anon.text);
    assert.strictEqual(anon.json.anonymous, true);
    assert.strictEqual(anon.json.closesAt, new Date(NOW + 90 * DAY).toISOString());
    assert.ok(!('votes' in anon.json), 'no votes field on an anonymous poll');
    assert.notStrictEqual(anon.json.id, id);
    const read = await api.get(tokens.cho, id);
    assert.strictEqual(read.status, 200);
    assert.deepStrictEqual(documented(read.json), documented(res.json));
    const ten = await api.create(tokens.ana, { title: 'T'.repeat(120), options: Array.from({ length: 10 }, (_, i) => `${'o'.repeat(79)}${i}`), closesAt: new Date(NOW + 60000).toISOString() });
    assert.strictEqual(ten.status, 201, 'the limits themselves are allowed');
    assert.strictEqual((await api.get(tokens.ana, 'no-such-poll')).json?.code, 'NO_POLL');
  });
});

test('invalid polls answer 400', async () => {
  await withService(async ({ tokens, api }) => {
    const ok = { title: 'Lunch', options: ['Pizza', 'Soup'] };
    const bad = [
      {}, { ...ok, title: '' }, { ...ok, title: 'T'.repeat(121) }, { ...ok, title: 7 },
      { ...ok, options: ['Only one'] }, { ...ok, options: Array.from({ length: 11 }, (_, i) => `x${i}`) }, { ...ok, options: ['Same', 'Same'] },
      { ...ok, options: ['A', ''] }, { ...ok, options: ['A', 'B'.repeat(81)] }, { ...ok, options: ['A', 3] }, { ...ok, options: 'A,B' },
      { ...ok, anonymous: 'yes' }, { ...ok, closesAt: new Date(NOW).toISOString() }, { ...ok, closesAt: new Date(NOW - 1000).toISOString() },
      { ...ok, closesAt: new Date(NOW + 90 * DAY + 1000).toISOString() }, { ...ok, closesAt: 'next friday' }, { ...ok, closesAt: NOW + DAY },
    ];
    for (const body of bad) {
      const res = await api.create(tokens.ana, body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body).slice(0, 90)} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 'BAD_REQUEST');
    }
  });
});

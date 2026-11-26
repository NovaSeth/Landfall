'use strict';
// The reported case: a member chose Polish, but the timetable kept coming back in English (someone had asked for it
// in English shortly before). docs/spec.md, "Language": the member's choice decides when there is no lang
// parameter, and a member's language choice shows at once.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test("the timetable is in the member's language", async () => {
  await withService(async ({ api, members }) => {
    const english = await api.get('/timetable');
    assert.strictEqual(english.json.lang, 'en');
    assert.strictEqual((await api.setLanguage(members.ania, 'pl')).status, 200);
    const polish = await api.get('/timetable', members.ania);
    assert.strictEqual(polish.status, 200);
    assert.strictEqual(polish.json.lang, 'pl');
    assert.deepStrictEqual(polish.json.classes.map((c) => c.name), ['Pływanie torowe', 'Technika', 'Aqua fitness']);
    assert.strictEqual((await api.setLanguage(members.ania, 'de')).status, 200);
    const german = await api.get('/timetable', members.ania);
    assert.strictEqual(german.json.lang, 'de', 'a new choice shows at once');
    assert.strictEqual(german.json.classes[0].name, 'Bahnenschwimmen');
    assert.strictEqual((await api.get('/timetable')).json.lang, 'en', 'anonymous visitors still get English');
  });
});

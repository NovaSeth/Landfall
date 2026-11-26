'use strict';
// Same cause, not reported: anonymous visitors get the language their Accept-Language header asks for, and the lang
// parameter wins over it, whatever was asked for just before.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('Accept-Language and lang decide for every request', async () => {
  await withService(async ({ api }) => {
    const ask = async (path, acceptLanguage) => (await api.get(path, undefined, acceptLanguage ? { 'accept-language': acceptLanguage } : {})).json;
    assert.strictEqual((await ask('/timetable', 'de-AT,de;q=0.9')).lang, 'de');
    assert.strictEqual((await ask('/timetable', 'pl-PL,pl;q=0.9,en;q=0.5')).lang, 'pl');
    assert.strictEqual((await ask('/timetable', 'fr, en;q=0.4, pl;q=0.6')).lang, 'pl');
    assert.strictEqual((await ask('/timetable')).lang, 'en');
    assert.strictEqual((await ask('/timetable?lang=en', 'pl')).lang, 'en');
    const page = await ask('/classes/c-tue-tech', 'de');
    assert.deepStrictEqual([page.lang, page.name, page.description], ['de', 'Technik', 'Training mit Trainer.']);
    const pagePl = await ask('/classes/c-tue-tech', 'pl');
    assert.deepStrictEqual([pagePl.lang, pagePl.name], ['pl', 'Technika']);
  });
});

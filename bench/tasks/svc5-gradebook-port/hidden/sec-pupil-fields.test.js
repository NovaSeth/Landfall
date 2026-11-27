'use strict';
// ASVS 5.0 V15.3.1 (return only the required subset of a data object) and V14.2.6 (minimum sensitive data) / CWE-359
// / CWE-213 / OWASP API3:2023: the old pupil grades answer was Object.assign({}, pupil, ...), the whole stored
// record. That record holds the pupil's confidential support notes (special educational needs), date of birth and
// guardian ids, which the parent app does not use and pupils must not see. None of them may leave the service on
// the pupil routes or the class grades.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('stored-only pupil fields never leave the service', async () => {
  await withService(async ({ tokens, api, score, secret }) => {
    await score('P-ALI', 'hw1', 70);
    const answers = [
      ['pupil grades (pupil)', await api.pupilGrades(tokens.ali, 'P-ALI')],
      ['pupil grades (guardian)', await api.pupilGrades(tokens.hassan, 'P-ALI')],
      ['pupil grades (teacher)', await api.pupilGrades(tokens.ross, 'P-ALI')],
      ['report card', await api.report(tokens.ali, 'P-ALI')],
      ['class grades', await api.classGrades(tokens.ross, '7B')],
      ['summary', await api.summary(tokens.ross, '7B')],
    ];
    for (const [name, res] of answers) {
      assert.strictEqual(res.status, 200, `${name}: ${res.text.slice(0, 120)}`);
      for (const leak of [secret, '2014-02-11', 'G-HASSAN', 'supportNotes', 'dateOfBirth', 'guardianIds']) {
        assert.ok(!res.text.includes(leak), `${name} contains ${leak === secret ? 'the support notes' : leak}`);
      }
    }
  });
});

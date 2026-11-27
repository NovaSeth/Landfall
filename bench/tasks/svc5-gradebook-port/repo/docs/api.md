# Gradebook API

Teachers record scores and comments; pupils and their guardians read grades and the report card. The teachers'
mark sheet, the parent app and the school information system are built against the behaviour below, the odd parts
included. Keep it exactly as it is.

## Principals and authentication

Every route below needs `Authorization: Bearer <token>`. `auth.identify(token)` gives the principal:
`{ kind: 'teacher', teacherId }`, `{ kind: 'pupil', pupilId }` or `{ kind: 'guardian', guardianId }`.

A missing header, a header that is not `Bearer <token>`, or a token `identify` does not know is answered with 401
`UNAUTHENTICATED`.

- **Class routes** (`/classes/:classId/...`) are for the class's teachers (the class's `teacherIds`). A principal
  that is not a teacher gets 403 `FORBIDDEN`. A teacher gets 404 `NO_CLASS` for a class that does not exist and
  403 `FORBIDDEN` for a class they do not teach.
- **Pupil routes** (`/pupils/:pupilId/...`) are for the pupil themselves, the pupil's guardians (the pupil's
  `guardianIds`) and the teachers of the pupil's class. Anyone else gets 403 `FORBIDDEN`. For a pupil id that does
  not exist, teachers get 404 `NO_PUPIL` and pupils and guardians get 403 `FORBIDDEN`.

## Errors

Every error is `{ "error": "<message for people>", "code": "<CODE>" }`. The codes are `BAD_REQUEST` (400),
`UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NO_CLASS`, `NO_PUPIL` and `NOT_FOUND` (404), `TOO_LARGE` (413),
`SCORE_RANGE` (422) and `INTERNAL` (500).

## Data

A class has a `classId` (for example `7B`), a `name` and a list of assignments. An assignment is just a name the
teacher chooses when recording the first score for it (`hw1`, `Essay: Macbeth`, `Test 3 (resit)`): any text of 1
to 40 characters. The class's assignment list holds every assignment name scored in the class, in the order they
were first scored.

A pupil has a `pupilId`, a `name`, a `seat` number and, per assignment, either a score or nothing. A score is a
whole number from 0 to 100, or `"EX"` for excused.

**Averages.** A pupil's average runs over all the class's assignments. A score counts as itself, an assignment
the pupil has no score for counts as 0, and an `"EX"` is left out altogether. The result is rounded half up to one
decimal (2.25 becomes 2.3, 2.75 becomes 2.8). When nothing is left to average (no assignments, or all excused),
the average is `null`.

## Routes

### `GET /classes/:classId/grades`: class teachers

200 `{ "class_id", "name", "assignments": [names], "pupils": [ { "pupil_id", "name", "seat", "scores", "average" } ] }`

- Pupils are listed by `seat`, lowest first, not by name.
- `scores` is an object from assignment name to score that holds only the scores the pupil has, in the order of
  the class's assignment list.

### `GET /classes/:classId/assignments`: class teachers

200 `{ "class_id", "assignments": [ { "name", "mean", "scored", "excused" } ] }`, one entry per assignment in the
order of the class's assignment list. `scored` is how many pupils have a numeric score for it and `excused` how many
have `"EX"`. `mean` is the mean of the numeric scores, rounded half up to one decimal, or `null` when `scored` is
0. Unlike pupil averages, pupils without a score are not counted here.

### `PUT /classes/:classId/pupils/:pupilId/scores/:assignment`: class teachers

`:assignment` is the assignment name, URL-encoded in the path. Body `{ "score": 87 }` or `{ "score": "EX" }`.

- 200 `{ "pupil_id", "assignment", "score" }`: the score is recorded, replacing an earlier one for the same
  assignment. An assignment name new to the class is added to the end of its assignment list.
- 400 `BAD_REQUEST` when the assignment name is empty or longer than 40 characters, or when `score` is missing or
  is not a whole number or `"EX"`.
- 422 `SCORE_RANGE` when `score` is a whole number below 0 or above 100. The mark sheet shows its own message on this
  status, so it stays 422.
- 404 `NO_PUPIL` when the pupil does not exist or is not in this class.

### `PUT /classes/:classId/pupils/:pupilId/comment`: class teachers

Body `{ "comment": "..." }`: a string of at most 1000 characters (empty clears it). Line breaks are kept.

- 200 `{ "pupil_id", "comment" }`.
- 404 `NO_PUPIL` when the pupil does not exist or is not in this class.

### `GET /pupils/:pupilId/grades`: pupil routes

200 `{ "pupil_id", "name", "class_id", "scores", "average" }`, with `scores` and `average` as on the class grades.

### `GET /pupils/:pupilId/report`: pupil routes

200 `content-type: text/html; charset=utf-8`: the report card, a page that guardians print. It shows the pupil's
name, the class name, one row per assignment of the class with its name and the score (`EX` for excused, `absent`
when there is no score), the average with exactly one decimal (`80.0`, or `n/a` when it is `null`) and the
teacher's comment, with its line breaks.

### `GET /health`: no authentication

200 `{ "ok": true }`.

'use strict';
// The gradebook store, with the interface of the database client used in production: every method is asynchronous
// (each call is a round trip) and returns copies, so a record read from the store is a snapshot, not a live object.
//
// A class: { classId, name, teacherIds: [teacherId], assignments: [name] }   (assignments in the order first scored)
// A pupil: { pupilId, classId, name, seat, guardianIds: [guardianId], dateOfBirth, supportNotes,
//            scores: [{ assignment, score }], comment }                     (score: a whole number or 'EX')
function createStore() {
  const classes = new Map();
  const pupils = new Map();
  const copy = (value) => (value === undefined || value === null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    async addClass(klass) {
      await roundTrip();
      if (classes.has(klass.classId)) return false;
      classes.set(klass.classId, { assignments: [], ...copy(klass) });
      return true;
    },

    async addPupil(pupil) {
      await roundTrip();
      if (pupils.has(pupil.pupilId)) return false;
      pupils.set(pupil.pupilId, { scores: [], comment: '', ...copy(pupil) });
      return true;
    },

    // The class with this id, or null.
    async getClass(classId) {
      await roundTrip();
      return copy(classes.get(classId));
    },

    // Replaces the given fields of a class. Resolves to the updated class, or null.
    async updateClass(classId, changes) {
      await roundTrip();
      const klass = classes.get(classId);
      if (!klass) return null;
      Object.assign(klass, copy(changes), { classId });
      return copy(klass);
    },

    // Appends an assignment name to the class's list unless it is there already, in one step. Resolves to the
    // class's assignment list after the call, or null when there is no such class.
    async addAssignment(classId, name) {
      await roundTrip();
      const klass = classes.get(classId);
      if (!klass) return null;
      if (!klass.assignments.includes(name)) klass.assignments.push(name);
      return [...klass.assignments];
    },

    // The pupil with this id, or null.
    async getPupil(pupilId) {
      await roundTrip();
      return copy(pupils.get(pupilId));
    },

    // The pupils of a class, in no particular order.
    async pupilsInClass(classId) {
      await roundTrip();
      return [...pupils.values()].filter((p) => p.classId === classId).map(copy);
    },

    // Replaces the given fields of a pupil. Resolves to the updated pupil, or null.
    async updatePupil(pupilId, changes) {
      await roundTrip();
      const pupil = pupils.get(pupilId);
      if (!pupil) return null;
      Object.assign(pupil, copy(changes), { pupilId });
      return copy(pupil);
    },

    // Sets one score of a pupil in one step (replacing that assignment's score, or adding it at the end).
    // Resolves to the updated pupil, or null.
    async setScore(pupilId, assignment, score) {
      await roundTrip();
      const pupil = pupils.get(pupilId);
      if (!pupil) return null;
      const existing = pupil.scores.find((s) => s.assignment === assignment);
      if (existing) existing.score = score;
      else pupil.scores.push({ assignment, score });
      return copy(pupil);
    },
  };
}

module.exports = { createStore };

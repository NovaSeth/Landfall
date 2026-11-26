'use strict';

// In-memory store with the interface of the database client used in production: every method is asynchronous and
// returns copies, so a record read from the store is a snapshot, not a live object.
function createStore() {
  const projects = new Map();
  const files = new Map();
  const copy = (value) => (value ? structuredClone(value) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    async insertProject(project) {
      await roundTrip();
      projects.set(project.id, copy(project));
      return copy(project);
    },
    async getProject(id) {
      await roundTrip();
      return copy(projects.get(id));
    },
    // A file record holds its content as a Buffer.
    async insertFile(file) {
      await roundTrip();
      files.set(file.id, copy(file));
      return copy(file);
    },
    async getFile(id) {
      await roundTrip();
      return copy(files.get(id));
    },
    // The files of a project, oldest first.
    async listFiles(projectId) {
      await roundTrip();
      return [...files.values()].filter((f) => f.projectId === projectId).sort((a, b) => a.createdAt - b.createdAt || a.seq - b.seq).map(copy);
    },
  };
}

module.exports = { createStore };

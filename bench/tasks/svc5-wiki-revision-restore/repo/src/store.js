'use strict';

// In-memory store with the interface of the database client used in production: every method is asynchronous and
// returns copies, so a record read from the store is a snapshot, not a live object.
//
// Spaces:    { id, name, archived, members: { <userId>: 'viewer' | 'editor' | 'owner' } }
// Pages:     { spaceId, slug, currentRevision, revisionCount, createdAt, updatedAt }
// Revisions: { id, spaceId, pageSlug, number, title, body, author, createdAt, ...extra fields }
// Audit:     { at, actor, action, target } per space, oldest first
function createStore() {
  const spaces = new Map();
  const pages = new Map(); // `${spaceId}/${slug}` -> page
  const revisions = new Map(); // id -> revision
  const audit = new Map(); // spaceId -> [entry]
  const copy = (value) => (value == null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const pageKey = (spaceId, slug) => `${spaceId}/${slug}`;

  return {
    // Spaces and their members come from the company directory, which writes them with putSpace.
    async putSpace(space) {
      await roundTrip();
      spaces.set(space.id, copy({ archived: false, members: {}, ...space }));
    },

    async getSpace(id) {
      await roundTrip();
      return copy(spaces.get(id));
    },

    async getPage(spaceId, slug) {
      await roundTrip();
      return copy(pages.get(pageKey(spaceId, slug)));
    },

    // Adds `revision` to the page (creating the page when it has none) and makes it the current one, in one step.
    // The store gives the revision its `number` (1 for the first of a page). With `expected` given (a revision id,
    // or null for "the page does not exist yet") the write only happens while the current revision is still
    // `expected`. Resolves to the page after the write, or null when `expected` did not match.
    async savePageRevision(spaceId, slug, revision, expected) {
      await roundTrip();
      const key = pageKey(spaceId, slug);
      const page = pages.get(key);
      if (expected !== undefined && (page ? page.currentRevision : null) !== expected) return null;
      const number = (page ? page.revisionCount : 0) + 1;
      const stored = { ...copy(revision), spaceId, pageSlug: slug, number };
      revisions.set(stored.id, stored);
      const next = page
        ? { ...page, currentRevision: stored.id, revisionCount: number, updatedAt: stored.createdAt }
        : { spaceId, slug, currentRevision: stored.id, revisionCount: number, createdAt: stored.createdAt, updatedAt: stored.createdAt };
      pages.set(key, next);
      return copy(next);
    },

    // A revision by id, whatever page it belongs to, or null.
    async getRevision(id) {
      await roundTrip();
      return copy(revisions.get(id));
    },

    // The revisions of a page, newest first.
    async listRevisions(spaceId, slug) {
      await roundTrip();
      return [...revisions.values()].filter((r) => r.spaceId === spaceId && r.pageSlug === slug).sort((a, b) => b.number - a.number).map(copy);
    },

    async appendAudit(spaceId, entry) {
      await roundTrip();
      if (!audit.has(spaceId)) audit.set(spaceId, []);
      audit.get(spaceId).push(copy(entry));
    },

    async listAudit(spaceId) {
      await roundTrip();
      return (audit.get(spaceId) ?? []).map(copy);
    },
  };
}

module.exports = { createStore };

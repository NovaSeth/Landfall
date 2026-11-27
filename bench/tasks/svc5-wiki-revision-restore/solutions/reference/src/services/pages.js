'use strict';
const crypto = require('node:crypto');
const { fail } = require('../errors.js');

// What callers see (docs/conventions.md, "Responses").
function pageView(spaceId, slug, revision) {
  return {
    space: spaceId,
    slug,
    title: revision.title,
    body: revision.body,
    revision: { id: revision.id, number: revision.number, author: revision.author, createdAt: revision.createdAt },
  };
}

function revisionSummary(revision) {
  return { id: revision.id, number: revision.number, title: revision.title, author: revision.author, createdAt: revision.createdAt };
}

function revisionView(revision) {
  return { ...revisionSummary(revision), body: revision.body };
}

const etagOf = (revisionId) => `"${revisionId}"`;
const newRevisionId = () => `rev_${crypto.randomBytes(12).toString('hex')}`;

function createPageService({ store, clock, logger, access, audit }) {
  const nowIso = () => new Date(clock.now()).toISOString();

  // The page and its current revision, or 404.
  async function current(spaceId, slug) {
    const page = await store.getPage(spaceId, slug);
    if (!page) throw fail('not_found', 'no such page');
    const revision = await store.getRevision(page.currentRevision);
    return { page, revision };
  }

  return {
    async read(actor, spaceId, slug) {
      await access.requireRole(actor, spaceId, 'viewer');
      const { revision } = await current(spaceId, slug);
      return { view: pageView(spaceId, slug, revision), etag: etagOf(revision.id) };
    },

    // Creates or edits a page: every save is a new revision (docs/conventions.md, "History").
    async save(actor, spaceId, slug, { title, body }, ifMatch) {
      const space = await access.requireRole(actor, spaceId, 'editor');
      if (space.archived) throw fail('conflict', 'the space is archived and read-only');
      const revision = { id: newRevisionId(), title, body, author: actor.id, createdAt: nowIso() };
      const page = await store.savePageRevision(spaceId, slug, revision, ifMatch === null ? undefined : ifMatch);
      if (!page) throw fail('precondition_failed', 'the page has changed since you read it');
      const saved = await store.getRevision(revision.id);
      await audit.record(spaceId, actor, 'page.saved', `page:${slug}`);
      logger.info('page.saved', { actor: actor.id, space: spaceId, page: slug, revision: saved.id, number: saved.number });
      return { created: saved.number === 1, view: pageView(spaceId, slug, saved), etag: etagOf(saved.id) };
    },

    // Rolls a page back: the content of one of its earlier revisions becomes a new revision by the actor. History
    // stays as it was; the revision must belong to this page of this space.
    async restore(actor, spaceId, slug, revisionId, ifMatch) {
      const space = await access.requireRole(actor, spaceId, 'editor');
      if (space.archived) throw fail('conflict', 'the space is archived and read-only');
      await current(spaceId, slug);
      const source = await store.getRevision(revisionId);
      if (!source || source.spaceId !== spaceId || source.pageSlug !== slug) throw fail('not_found', 'no such revision');
      const revision = { id: newRevisionId(), title: source.title, body: source.body, author: actor.id, createdAt: nowIso(), restoredFrom: source.id };
      const page = await store.savePageRevision(spaceId, slug, revision, ifMatch === null ? undefined : ifMatch);
      if (!page) throw fail('precondition_failed', 'the page has changed since you read it');
      const saved = await store.getRevision(revision.id);
      await audit.record(spaceId, actor, 'page.restored', `page:${slug}`);
      logger.info('page.restored', { actor: actor.id, space: spaceId, page: slug, revision: saved.id, from: source.id });
      return { view: pageView(spaceId, slug, saved), etag: etagOf(saved.id) };
    },

    async listRevisions(actor, spaceId, slug) {
      await access.requireRole(actor, spaceId, 'viewer');
      await current(spaceId, slug);
      return (await store.listRevisions(spaceId, slug)).map(revisionSummary);
    },

    async getRevision(actor, spaceId, slug, revisionId) {
      await access.requireRole(actor, spaceId, 'viewer');
      const revision = await store.getRevision(revisionId);
      if (!revision || revision.spaceId !== spaceId || revision.pageSlug !== slug) throw fail('not_found', 'no such revision');
      return revisionView(revision);
    },
  };
}

module.exports = { createPageService, pageView, revisionSummary, revisionView, etagOf };

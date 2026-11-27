'use strict';
// Local development server: node src/dev.js <library folder>
const path = require('node:path');
const { createServer } = require('./server.js');
const { createSessions } = require('./sessions.js');

const root = path.resolve(process.argv[2] ?? '.');
const sessions = createSessions();
createServer({ root, sessions, logger: console }).listen(8080, () => {
  console.log(`http://localhost:8080/library/  (library: ${root})`);
  console.log(`singer cookie:    sid=${sessions.issue('sam', 'singer')}`);
  console.log(`librarian cookie: sid=${sessions.issue('lee', 'librarian')}`);
});

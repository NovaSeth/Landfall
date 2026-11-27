// The two hooks. They never run project code: the only programs they start are "git rev-parse", "git ls-files" and
// "git hash-object", with the repository's own configuration unable to add one. They never block twice in a row, and
// anything unexpected (bad input, no repository, git too slow) ends in "allow": a hook must not get in the way.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ID, emptyTree, headCommit, repo, stateOf } from './git.mjs';
import { loadConfig } from './detect.mjs';
import { logEvent, pruneSessions, readJson, receiptFile, sessionFile, writeJson } from './store.mjs';

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Everything a hook does with git draws from one budget, well inside the timeout in hooks.json.
const BUDGET_MS = 8000;
export const budget = () => Date.now() + BUDGET_MS;
// What every git call of a hook gets: the shared deadline, and no transport. In a repository configured as a partial
// clone, reading a missing object would otherwise fetch it through whatever command that configuration names.
const offline = (deadline) => ({ deadline, env: { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' } });
export const rules = () => readFileSync(join(PLUGIN_ROOT, 'rules.md'), 'utf8').trim();

// A hook swallows its own failures; LANDFALL_DEBUG=1 shows them when one needs diagnosing.
const debug = (error) => { if (process.env.LANDFALL_DEBUG) process.stderr.write(`landfall hook: ${error?.stack ?? error}\n`); };
const named = (input) => typeof input?.cwd === 'string' && typeof input.session_id === 'string' && input.session_id !== '';
// A session record is trusted only in the exact shape SessionStart writes: other programs can write that file too.
const is = (value, shape) => typeof value === 'string' && shape.test(value);
const SHA256 = /^[0-9a-f]{64}$/;
const valid = (s) => (s && is(s.state, SHA256) && is(s.code, SHA256) && (s.head === null || is(s.head, ID)) ? s : null);
// SessionStart, first half: the rules for the model. Printed before anything that can be slow.
export const sessionRules = () => ({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: rules() } });

// SessionStart, second half: remember where this session starts. A resumed or compacted session keeps its record.
export function recordSession(input, deadline = budget()) {
  try {
    if (!named(input)) return;
    const opts = offline(deadline);
    const r = repo(input.cwd, opts);
    if (!r) return;
    const file = sessionFile(r.dataDir, input.session_id);
    if (!valid(readJson(file))) {
      const head = headCommit(r.root, opts);
      const state = stateOf(r, { ...opts, docs: loadConfig(r.root).config.docs });
      if (state) writeJson(file, { state: state.id, code: state.code, head, at: new Date().toISOString() });
    }
    pruneSessions(r.dataDir);
  } catch (error) { debug(error); }
}

// Stop: when this session changed more than documentation and the gate has not run on exactly this state against the
// session's starting point, ask once for the gate.
export function stop(input, deadline = budget()) {
  try {
    if (!named(input) || input.stop_hook_active) return null;
    const opts = offline(deadline);
    const r = repo(input.cwd, opts);
    if (!r) return null;
    const session = valid(readJson(sessionFile(r.dataDir, input.session_id)));
    if (!session) return null;
    const { docs } = loadConfig(r.root).config;
    const now = stateOf(r, { ...opts, docs });
    if (!now || now.id === session.state) return null; // unknown, or nothing changed in this session
    if (now.code === session.code) return null; // everything that is not documentation is as it was: nothing to prove
    const receipt = readJson(receiptFile(r.dataDir));
    if (receipt?.state === now.id && receipt.base === (session.head ?? 'none')) {
      // The gate ran on this state. If it failed, the model knows; make sure the person does too.
      return receipt.pass === true ? null : { systemMessage: 'Landfall: the last check on this code failed. The work is not done.' };
    }
    // The command that covers this session: everything since the commit it started at (exactly that commit, so that a
    // rewind or a rebase is part of the change), or since nothing when there was none.
    const command = session.head ? `landfall check --since ${session.head}`
      : headCommit(r.root, opts) ? `landfall check --since ${emptyTree(r.root, opts)}` : 'landfall check';
    logEvent(r.dataDir, { event: 'stop-nudge' });
    return {
      decision: 'block',
      reason: `Landfall: files changed in this session and the gate has not run on this state. Run \`${command}\` now and read its output. Fix what this session broke; if you cannot, say exactly what fails and why. Do not fix a failure in something this session did not touch: report it instead. Then finish.`,
    };
  } catch (error) {
    debug(error);
    return null;
  }
}

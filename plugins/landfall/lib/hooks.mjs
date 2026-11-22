// The two hooks. They never run project code and never block twice in a row.
// Anything unexpected (bad input, no repository, git too slow) ends in "allow": a hook must not get in the way.
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedPaths, repo, treeId } from './git.mjs';
import { loadConfig } from './detect.mjs';
import { isDoc } from './paths.mjs';
import { logEvent, pruneSessions, readJson, receiptFile, sessionFile, writeJson } from './store.mjs';

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const rules = () => readFileSync(join(PLUGIN_ROOT, 'rules.md'), 'utf8').trim();

// A hook swallows its own failures; LANDFALL_DEBUG=1 shows them when one needs diagnosing.
const debug = (error) => { if (process.env.LANDFALL_DEBUG) process.stderr.write(`landfall hook: ${error?.stack ?? error}\n`); };

// SessionStart: hand the model the rules and remember the tree this session starts from.
export function sessionStart(input) {
  try {
    const r = input?.cwd ? repo(input.cwd) : null;
    if (r && input.session_id) {
      mkdirSync(r.dataDir, { recursive: true });
      const file = sessionFile(r.dataDir, input.session_id);
      if (!existsSync(file)) { // a resumed or compacted session keeps its original starting point
        const tree = treeId(r);
        if (tree) writeJson(file, { tree, at: new Date().toISOString() });
      }
      pruneSessions(r.dataDir);
    }
  } catch (error) { debug(error); /* the rules below are still delivered */ }
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: rules() } };
}

// Stop: when this session changed code and the gate has not run on exactly this code, ask once for the gate.
export function stop(input) {
  try {
    if (!input || input.stop_hook_active || !input.cwd || !input.session_id) return null;
    const r = repo(input.cwd);
    if (!r) return null;
    const session = readJson(sessionFile(r.dataDir, input.session_id));
    if (!session?.tree) return null;
    const tree = treeId(r);
    if (!tree || tree === session.tree) return null; // nothing changed in this session
    const changes = changedPaths(r.root, session.tree, tree);
    const { config } = loadConfig(r.root);
    if (!changes || changes.every((c) => isDoc(c.path, config.docs))) return null; // documentation needs no gate
    const receipt = readJson(receiptFile(r.dataDir));
    if (receipt?.tree === tree) {
      // The gate ran on this code. If it failed, the model knows; make sure the person does too.
      return receipt.pass ? null : { systemMessage: 'Landfall: the last check on this code failed. The work is not done.' };
    }
    logEvent(r.dataDir, { event: 'stop-nudge' });
    return {
      decision: 'block',
      reason: `Landfall: the code changed and the gate has not run on this version. Run \`landfall check --base ${session.tree.slice(0, 12)}\` now and read its output. Fix what fails. If you cannot, say exactly what fails and why. Then finish.`,
    };
  } catch (error) {
    debug(error);
    return null;
  }
}

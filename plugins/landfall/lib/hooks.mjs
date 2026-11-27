// The one hook: the rules for the model at session start. It reads nothing from the session and starts no program, no
// git and no project code, so the repository can neither slow it down nor make it run anything. cli.mjs turns any
// failure into exit 0 with no output: a hook must not get in the way.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const rules = () => readFileSync(join(PLUGIN_ROOT, 'rules.md'), 'utf8').trim();
export const sessionRules = () => ({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: rules() } });

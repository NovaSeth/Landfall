// landfall: check | secrets | stats | rules | hook <event> | --version | --help
import { readFileSync, writeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HELP = `landfall: a definition of done for coding agents

  landfall check [--base <ref> | --since <commit>] [--strict] [--json] [--verbose]
      Run the project's test, lint and type-check commands and inspect the diff.
      --base <ref>   compare with this instead of HEAD. A commit or branch means "what this branch added": the
                     comparison starts at its merge base with HEAD (CI: the target branch). A tree id is used as it is.
      --since <commit>  everything that changed in the working tree since exactly that commit, a rewind or a rebase
                     included (the reminder at the end of a session names this form)
      --strict       notes fail the check too (for CI)
      --json         print the result as JSON
      --verbose      stream the commands' output
      Exit code: 0 pass, 1 fail, 2 could not run (bad usage or configuration, or git could not show the change).
  landfall secrets [--json]
      Look for credentials in the files of the working tree, tracked and untracked (the gate reads only what a change
      adds). Ignored files, symbolic links and lock files are not read; the last two are listed.
      Prints locations and kinds, never values. Exit code: 0 none found, 1 found, 2 could not run.
  landfall stats [--json]
      What the gate did in this repository (from its local log). Exit code: 0, or 2 outside a repository.
  landfall rules
      Print the rules Landfall gives the model at session start.
  landfall --version

Commands come from landfall.json ({"test": "...", "lint": "...", "typecheck": "...",
"checks": {"build": "...", "audit": "..."}}) or are detected from the project's manifest. Documentation: https://github.com/NovaSeth/Landfall
`;

function readStdin(limit = 1_000_000, deadlineMs = 2000) {
  return new Promise((done) => {
    let data = '';
    // A hook must not wait forever for stdin. Destroying it lets the process end while the writer still holds the pipe.
    const timer = setTimeout(() => { process.stdin.destroy(); done(data); }, deadlineMs);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { if (data.length < limit) data += chunk; });
    process.stdin.on('end', () => { clearTimeout(timer); done(data); });
    process.stdin.on('error', () => { clearTimeout(timer); done(data); });
  });
}

async function hook(event) {
  // Malformed input, an unknown event or any failure ends in exit 0 with no output: the session continues untouched.
  try {
    const { budget, recordSession, sessionRules, stop } = await import('./hooks.mjs');
    const deadline = budget();
    // Written synchronously: the rules are out before any git call, whatever happens to this process afterwards.
    const print = (out) => { if (out) writeSync(1, `${JSON.stringify(out)}\n`); };
    let input = null;
    try { input = JSON.parse(await readStdin()); } catch { input = null; }
    if (event === 'session-start') { print(sessionRules()); recordSession(input, deadline); }
    else if (event === 'stop') print(stop(input, deadline));
  } catch { /* fail open */ }
  return 0;
}

// Returns the exit code. An exception is left to the launcher, which prints one line and exits with 2: exit code 1 is
// reserved for "the check failed".
export async function main([command, ...rest]) {
  if (command === 'hook') return hook(rest[0]);
  if (command === '--version' || command === '-v') {
    process.stdout.write(`${JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8')).version}\n`);
    return 0;
  }
  if (!command || command === '--help' || command === '-h' || command === 'help') { process.stdout.write(HELP); return 0; }
  if (command === 'rules') { process.stdout.write(`${(await import('./hooks.mjs')).rules()}\n`); return 0; }

  let options;
  try {
    options = parseArgs({ args: rest, options: { base: { type: 'string' }, since: { type: 'string' }, strict: { type: 'boolean' }, json: { type: 'boolean' }, verbose: { type: 'boolean' } } }).values;
    if (options.base !== undefined && options.since !== undefined) throw new Error('--base and --since exclude each other');
  } catch (error) {
    process.stderr.write(`landfall: ${error.message}\n\n${HELP}`);
    return 2;
  }
  const print = (result, render) => process.stdout.write(options.json ? `${JSON.stringify(result, null, 2)}\n` : render(result));
  if (command === 'check') {
    const { check, render } = await import('./check.mjs');
    const result = await check({ base: options.base ?? 'HEAD', since: options.since, strict: !!options.strict, verbose: !!options.verbose });
    if (result.problems) { process.stderr.write(render(result)); return 2; }
    print(result, render);
    return result.pass ? 0 : 1;
  }
  if (command === 'secrets') {
    const { scanTree, renderScan } = await import('./scan.mjs');
    const result = scanTree();
    if (result.problems) { process.stderr.write(renderScan(result)); return 2; }
    print(result, renderScan);
    return result.certain.length ? 1 : 0;
  }
  if (command === 'stats') {
    const { repo } = await import('./git.mjs');
    const { repoStats, renderStats } = await import('./stats.mjs');
    const r = repo(process.cwd());
    if (!r) { process.stderr.write('landfall stats: not inside a git repository\n'); return 2; }
    print(repoStats(r.dataDir), renderStats);
    return 0;
  }
  process.stderr.write(`landfall: unknown command "${command}"\n\n${HELP}`);
  return 2;
}

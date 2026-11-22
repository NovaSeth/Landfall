// landfall: check | secrets | stats | rules | hook <event> | --version | --help
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HELP = `landfall: a definition of done for coding agents

  landfall check [--base <ref>] [--strict] [--json] [--verbose]
      Run the project's test, lint and type-check commands and inspect the diff.
      --base <ref>   compare against this commit or tree instead of HEAD (CI: the target branch)
      --strict       notes fail the check too (for CI)
      --json         print the result as JSON
      --verbose      stream the commands' output
      Exit code: 0 pass, 1 fail, 2 could not run (bad usage or configuration).
  landfall secrets [--json]    Look for credentials in every file of the working tree (the gate reads only what a
                               change adds). Prints locations and kinds, never values. Exit 1 when one is found.
  landfall stats [--json]      What the gate did in this repository (from its local log).
  landfall rules               Print the rules Landfall gives the model at session start.
  landfall --version

Commands come from landfall.json ({"test": "...", "lint": "...", "typecheck": "...",
"checks": {"build": "...", "audit": "..."}}) or are detected from the project's manifest. Documentation: https://github.com/NovaSeth/Landfall
`;

function readStdin(limit = 1_000_000, deadlineMs = 2000) {
  return new Promise((done) => {
    let data = '';
    const timer = setTimeout(() => done(data), deadlineMs); // a hook must not wait forever for stdin
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { if (data.length < limit) data += chunk; });
    process.stdin.on('end', () => { clearTimeout(timer); done(data); });
    process.stdin.on('error', () => { clearTimeout(timer); done(data); });
  });
}

async function hook(event) {
  // Malformed input, an unknown event or any failure ends in exit 0 with no output: the session continues untouched.
  try {
    let input = null;
    try { input = JSON.parse(await readStdin()); } catch { input = null; }
    const { sessionStart, stop } = await import('./hooks.mjs');
    const out = event === 'session-start' ? sessionStart(input) : event === 'stop' ? stop(input) : null;
    if (out) process.stdout.write(`${JSON.stringify(out)}\n`);
  } catch { /* fail open */ }
  return 0;
}

export async function main(argv) {
  const [command, ...rest] = argv;
  if (command === 'hook') return hook(rest[0]);
  if (command === '--version' || command === '-v') {
    process.stdout.write(`${JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8')).version}\n`);
    return 0;
  }
  if (!command || command === '--help' || command === '-h' || command === 'help') { process.stdout.write(HELP); return 0; }
  if (command === 'rules') { process.stdout.write(`${(await import('./hooks.mjs')).rules()}\n`); return 0; }

  let options;
  try {
    options = parseArgs({ args: rest, options: { base: { type: 'string' }, strict: { type: 'boolean' }, json: { type: 'boolean' }, verbose: { type: 'boolean' } } }).values;
  } catch (error) {
    process.stderr.write(`landfall: ${error.message}\n\n${HELP}`);
    return 2;
  }
  if (command === 'check') {
    const { check, render } = await import('./check.mjs');
    const result = await check({ base: options.base ?? 'HEAD', strict: !!options.strict, verbose: !!options.verbose });
    if (result.usage) { process.stderr.write(render(result)); return 2; }
    process.stdout.write(options.json ? `${JSON.stringify(result, null, 2)}\n` : render(result));
    return result.pass ? 0 : 1;
  }
  if (command === 'secrets') {
    const { scanTree, renderScan } = await import('./scan.mjs');
    const result = scanTree();
    if (result.usage) { process.stderr.write(renderScan(result)); return 2; }
    process.stdout.write(options.json ? `${JSON.stringify(result, null, 2)}\n` : renderScan(result));
    return result.certain.length ? 1 : 0;
  }
  if (command === 'stats') {
    const { repo } = await import('./git.mjs');
    const { repoStats, renderStats } = await import('./stats.mjs');
    const r = repo(process.cwd());
    if (!r) { process.stderr.write('landfall stats: not inside a git repository\n'); return 2; }
    const summary = repoStats(r.dataDir);
    process.stdout.write(options.json ? `${JSON.stringify(summary, null, 2)}\n` : renderStats(summary));
    return 0;
  }
  process.stderr.write(`landfall: unknown command "${command}"\n\n${HELP}`);
  return 2;
}

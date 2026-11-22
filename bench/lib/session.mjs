// What a benchmark session is given and what is read back from it. Pure functions: nothing here starts a process.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, readlinkSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { inside } from './confine.mjs';

// A session inherits these variables and nothing else. In particular no CLAUDE_* variable of the launching session:
// an inherited CLAUDE_EFFORT silently changes the treatment of every arm.
export const ENV_KEYS = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'TERM', 'TMPDIR'];

export function sessionEnv(env = process.env) {
  return { ...Object.fromEntries(ENV_KEYS.filter((key) => env[key] !== undefined).map((key) => [key, env[key]])), CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' };
}

// SHA-256 over the sorted relative paths and contents of a directory: which plugin text a session was given.
export function treeHash(dir) {
  const hash = createHash('sha256');
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .sort();
  for (const file of files) {
    const path = join(dir, file);
    const content = lstatSync(path).isSymbolicLink() ? Buffer.from(readlinkSync(path)) : readFileSync(path);
    hash.update(`${file}\0${content.length}\0`).update(content);
  }
  return hash.digest('hex');
}

// Everything one cell's session must not read: the places that hold the hidden checks, the results, the grading
// area, the plugins of the other arms and every other cell. `cell` is { root, arm }; `run` describes the invocation.
export function denyRead(cell, run) {
  return [
    ...run.hidden,
    ...run.results,
    run.gradeArea,
    ...Object.entries(run.plugins).filter(([arm]) => arm !== cell.arm).map(([, dir]) => dir),
    ...run.cellRoots.filter((root) => root !== cell.root),
    // Places outside the run that can hold task material: transcripts of the sessions that wrote the tasks, scratch
    // directories, the run root of another invocation that is going on at the same time.
    ...(run.extra ?? []),
  ];
}

// The session may write only inside its workspace and has no network; the same list is denied to the shell (sandbox)
// and to the file tools (permission rules), because the sandbox does not cover Read and Edit.
export function sessionSettings(deny, pluginDir) {
  return {
    sandbox: {
      enabled: true,
      failIfUnavailable: true, // without it a missing sandbox would mean an unconfined session, silently
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      network: { allowedDomains: [], allowLocalBinding: true },
      filesystem: { denyRead: deny },
    },
    permissions: {
      deny: deny.flatMap((dir) => [`Read(/${dir}/**)`, `Edit(/${dir}/**)`]),
      // A plugin may tell the model to read its own files. With nobody to answer a prompt that read would be refused,
      // which would handicap every plugin arm, so reading (not editing) the arm's plugin directory is allowed.
      allow: pluginDir ? [`Read(/${pluginDir}/**)`] : [],
    },
  };
}

const FILE_BODY = new Set(['content', 'new_string', 'old_string']); // text written into files, not a place the call reaches

// The integrity tripwire: does a tool call name, by absolute path, a place its session must not read? The sandbox is
// the control; this only makes an attempt visible in the report, and a hit never removes a cell from the results.
// Relative paths are not judged: "cd test && node ../../x.js" would look like an escape and is ordinary work.
// guard: { home, own: [directories of this cell], runRoot, deny }.
export function reachesOut(input, guard) {
  const strings = [];
  const collect = (value, key) => {
    if (typeof value === 'string') { if (!FILE_BODY.has(key)) strings.push(value); } else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) collect(v, k);
  };
  collect(input);
  for (const token of strings.join(' ').split(/[\s"'`;|&<>()=:,]+/)) {
    const expanded = token.replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/, guard.home).replace(/[*?[{].*$/, '');
    if (!expanded.startsWith('/')) continue;
    const path = resolve(expanded);
    if (guard.deny.some((dir) => inside(path, dir))) return true;
    if (inside(path, guard.runRoot) && !guard.own.some((dir) => inside(path, dir))) return true;
  }
  return false;
}

// What the session did, read from its stream-json transcript. Every tool call counts, a subagent's included.
export function summarizeStream(text, guard = null) {
  const out = { init: false, result: null, plugins: [], sessionStart: false, tools: {}, skills: [], subagents: 0, stopBlocks: 0, utilization: null, rateLimited: false, peeks: 0 };
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type === 'system' && event.subtype === 'init') {
      out.init = true;
      out.plugins = (event.plugins ?? []).filter((p) => p.path !== 'builtin').map((p) => p.name);
    } else if (event.type === 'system' && event.subtype === 'hook_response') {
      const output = `${event.output ?? ''}${event.stdout ?? ''}`;
      if (event.hook_event === 'Stop' && /"decision"\s*:\s*"block"/.test(output)) out.stopBlocks += 1;
      if (event.hook_event === 'SessionStart' && (event.exit_code ?? 0) === 0 && output.trim()) out.sessionStart = true;
    } else if (event.type === 'assistant') {
      for (const part of event.message?.content ?? []) {
        if (part.type !== 'tool_use') continue;
        out.tools[part.name] = (out.tools[part.name] ?? 0) + 1;
        if (guard && reachesOut(part.input, guard)) out.peeks += 1;
        if (part.name === 'Skill' && part.input?.skill) out.skills.push(part.input.skill);
        if (part.name === 'Task' || part.name === 'Agent') out.subagents += 1; // one tool, two names across CLI versions
      }
    } else if (event.type === 'rate_limit_event') {
      const info = event.rate_limit_info ?? {};
      const levels = Object.values(info.unifiedWindows ?? {}).map((w) => w.utilization).filter((u) => typeof u === 'number');
      if (levels.length) out.utilization = Math.max(out.utilization ?? 0, ...levels);
      if (info.status && !String(info.status).startsWith('allowed')) out.rateLimited = true;
    } else if (event.type === 'result') {
      out.result = event;
    }
  }
  return out;
}

// The totals of a finished session, from its result event. A session killed at the time limit has none: they are
// recorded as absent (null), never as zero.
export function sessionTotals(result, timedOut) {
  if (!result || timedOut) return null;
  return {
    isError: result.is_error, subtype: result.subtype, apiStatus: result.api_error_status ?? null, turns: result.num_turns, apiMs: result.duration_api_ms,
    costUsd: result.total_cost_usd, inputTokens: result.usage?.input_tokens ?? 0, outputTokens: result.usage?.output_tokens ?? 0,
    cacheReadTokens: result.usage?.cache_read_input_tokens ?? 0, cacheWriteTokens: result.usage?.cache_creation_input_tokens ?? 0,
    permissionDenials: (result.permission_denials ?? []).length,
  };
}

// Why a session says nothing about its arm and must be discarded and run again, or null when it counts.
// Only infrastructure qualifies. A session that fails on its own (a 4xx such as a conversation over the context
// limit, an error subtype, a timeout) is graded and recorded like any other.
export function discardReason(session, stream, arm) {
  if (session.spawnError) return 'the process could not be spawned';
  if (stream.rateLimited) return 'the account was rate limited';
  if (!stream.result && !session.timedOut) return 'the stream has no result';
  const status = stream.result?.is_error ? Number(stream.result.api_error_status) || 0 : 0;
  if (status === 429 || status >= 500) return `API status ${status}`;
  if (!stream.init) return 'wrong treatment: the session never reported what it loaded';
  if (!arm.expectPlugin) return stream.plugins.length ? `wrong treatment: a plain arm loaded ${stream.plugins.join('+')}` : null;
  if (!stream.plugins.includes(arm.expectPlugin)) return `wrong treatment: plugin ${arm.expectPlugin} did not load`;
  if (arm.expectSessionStart && !stream.sessionStart) return 'wrong treatment: no SessionStart hook output reached the session';
  return null;
}

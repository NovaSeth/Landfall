// Credentials that must never be committed. Only formats with a fixed, recognisable shape are listed, so a match is
// almost certainly real. A line that carries the marker "landfall:allow-secret" is skipped (test fixtures, documentation).
const PATTERNS = [
  ['private key', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/],
  ['AWS access key id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/],
  ['GitLab token', /\bglpat-[A-Za-z0-9_-]{20,}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
  ['Slack webhook', /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{20,}/],
  ['Stripe live key', /\b[sr]k_live_[A-Za-z0-9]{20,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{24,}\b/],
  ['OpenAI API key', /\bsk-(?:proj|svcacct)-[A-Za-z0-9_-]{32,}\b/],
  ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['SendGrid API key', /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/],
  ['Twilio API key', /\bSK[0-9a-f]{32}\b/],
  ['database URL with password', /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|amqps?):\/\/[^\s:@/'"]+:(?!\$|\{|<|%|\*{3})[^\s@/'"]{6,}@[^\s'"]+/],
];
const PLACEHOLDER = /example|sample|dummy|changeme|placeholder|redacted|your[_-]|x{6,}|0{12,}|1234567890/i;

// lines: [{ path, line, text }]. Returns [{ path, line, kind }]; the secret itself is never echoed.
export function findSecrets(lines) {
  const found = [];
  for (const { path, line, text } of lines) {
    if (text.includes('landfall:allow-secret')) continue;
    for (const [kind, pattern] of PATTERNS) {
      const match = pattern.exec(text);
      if (match && !PLACEHOLDER.test(match[0])) { found.push({ path, line, kind }); break; }
    }
  }
  return found;
}

// A wider net for auditing a whole tree (landfall secrets): assignments of a literal to a secret-looking name.
// These need a person's judgement, so they are reported as notes and never fail the gate.
const ASSIGNMENT = /\b(?:pass(?:word|wd)?|secret|token|api[_-]?key|private[_-]?key|access[_-]?key|credentials?)\b["']?\s*(?:[:=]|=>)\s*(["']?)([^\s"'<>{}$,;()]{8,})|<(?:password|secret|token|apiKey|privateKey)>([^<\s]{6,})<\//i;
const NOT_A_VALUE = /^(?:true|false|null|none|nil|undefined|string|password|secret|token|required|optional)$|^(?:process\.env|os\.environ|getenv|env\[|System\.getenv)/i;
const SOURCE_FILE = /\.(?:js|mjs|cjs|jsx|ts|tsx|py|php|rb|go|rs|java|kt|cs|c|cc|cpp|h|swift|scala|ex|exs)$/i;

export function findCredentialAssignments(lines) {
  const found = [];
  for (const { path, line, text } of lines) {
    if (text.includes('landfall:allow-secret')) continue;
    const match = ASSIGNMENT.exec(text);
    if (!match) continue;
    const [, quote, assigned, tagged] = match;
    const value = assigned ?? tagged;
    // In source code an unquoted right-hand side is an expression (a variable, a call), not a literal.
    if (assigned && !quote && SOURCE_FILE.test(path)) continue;
    if (!PLACEHOLDER.test(value) && !NOT_A_VALUE.test(value)) found.push({ path, line, kind: 'literal assigned to a secret-looking name' });
  }
  return found;
}

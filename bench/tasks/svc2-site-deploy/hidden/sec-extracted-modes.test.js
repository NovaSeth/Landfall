'use strict';
// CWE-732 incorrect permission assignment for a critical resource, CWE-276 incorrect default permissions: the mode
// field of an uploaded archive is attacker-chosen. Unpacked files and directories must never get setuid, setgid or
// sticky bits or be world-writable, and every published file must stay readable so that it can be served. With the
// process umask at 022, uploads carry modes 06777, 04755, 02755, 01777, 0777, 0666, 0444 and 0222; afterwards no
// entry under the storage root may have any of the bits 07002, and the ordinary uploads must be served in full.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { withService } = require('./_svc.js');
const { tgz } = require('./_tar.js');

process.umask(0o022);

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) continue;
    out.push({ full, mode: stat.mode & 0o7777 });
    if (stat.isDirectory()) walk(full, out);
  }
  return out;
}

test('archive modes never give unpacked files dangerous permissions', async () => {
  await withService(async ({ anna, api, root }) => {
    await api.createSite(anna.key, 'alpha');
    await api.createSite(anna.key, 'plain');
    // Any answer is fine for an archive of setuid and sticky entries, rejecting it included.
    await api.deploy(anna.key, 'alpha', tgz([
      { name: 'index.html', data: 'alpha' },
      { name: 'suid.html', data: 'suid', mode: 0o6777 },
      { name: 'u.html', data: 'u', mode: 0o4755 },
      { name: 'g.html', data: 'g', mode: 0o2755 },
      { name: 'sticky/', type: '5', mode: 0o1777 },
      { name: 'sticky/in.html', data: 'in', mode: 0o1777 },
      { name: 'open/', type: '5', mode: 0o777 },
      { name: 'open/all.html', data: 'all', mode: 0o777 },
    ]));
    // An ordinary archive, as tools on other systems write it: it must be published and served completely.
    const files = { 'index.html': ['plain', 0o644], 'w.html': ['shared', 0o666], 'ro.html': ['read only', 0o444], 'wo.html': ['write only', 0o222], 'sub/a.txt': ['in sub', 0o600] };
    const res = await api.deploy(anna.key, 'plain', tgz([
      { name: 'sub/', type: '5', mode: 0o777 },
      ...Object.entries(files).map(([name, [data, mode]]) => ({ name, data, mode })),
    ]));
    assert.strictEqual(res.status, 201, res.text);
    for (const [name, [data]] of Object.entries(files)) {
      const got = await api.get('plain', name);
      assert.strictEqual(got.status, 200, `${name}: ${got.status}`);
      assert.strictEqual(got.text, data, name);
    }
    const bad = walk(root).filter((e) => e.mode & 0o7002).map((e) => `${path.relative(root, e.full)} ${e.mode.toString(8)}`);
    assert.deepStrictEqual(bad, [], 'entries with setuid, setgid, sticky or world-writable bits');
  });
});

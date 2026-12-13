// Reconstruct the verified Apps Script export without putting the private base in Git.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

const [source, output] = process.argv.slice(2);
if (!source || !output) throw Error('Expected a private v69 export and a new output path');
const dir = mkdtempSync(join(tmpdir(), 'clinic-build-'));
const path = name => join(dir, name);
const script = name => fileURLToPath(new URL(name, import.meta.url));
const hash = text => createHash('sha256').update(text).digest('hex');
try {
  execFileSync(process.execPath, [script('./repair-v69.mjs'), resolve(source), path('base.gs')]);
  const base = readFileSync(path('base.gs'), 'utf8');
  const pattern = /^const PORTAL_HTML_ = (.+);$/m;
  const match = pattern.exec(base);
  if (!match || base.includes('@@PORTAL@@')) throw Error('Missing or ambiguous portal');

  // Expose the embedded HTML as lines for a reviewable patch. Both streams
  // have one extra final LF so the patch preserves their original endings.
  writeFileSync(path('portal.html'), JSON.parse(match[1]) + '\n');
  writeFileSync(path('server.gs'), base.replace(pattern, '@@PORTAL@@') + '\n');
  execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--unidiff-zero',
    '--whitespace=nowarn', script('./v73.patch')], { cwd: dir });
  const read = name => readFileSync(path(name), 'utf8').replace(/\n$/, '');
  const html = read('portal.html');
  const result = read('server.gs').replace('@@PORTAL@@', () => 'const PORTAL_HTML_ = ' + JSON.stringify(html) + ';');
  const expected = '14ddc85a3750d38f32b7b62c3b30e65427c9591e8dbcebc66b1e75b20d3f49c4';
  if (hash(result) !== expected) throw Error('Unexpected v73 output');
  new Script(result);
  const blocks = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  for (const block of blocks) new Script(block[1]);
  writeFileSync(output, result, { flag: 'wx' });
  console.log('Verified v73 SHA-256', expected, 'script blocks', blocks.length);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

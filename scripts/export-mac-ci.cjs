'use strict';
// Copies ONLY the files the macOS build needs into a clean folder (default dist/mac-ci-repo) that can become its own
// public Git repository for the free GitHub Actions macOS runner. The browser project's own Git repo is not touched,
// and nothing is uploaded by this script.
//
//   node scripts/export-mac-ci.cjs [outDir]
//
// Never exported: private/ (Android signing key + password), evidence/, android/, runtime/, dist/, node_modules/, .env*.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const FILES = ['package.json', 'package-lock.json', 'LICENSE', 'PRIVACY.md', 'THIRD-PARTY-NOTICES.md', '.gitattributes',
  'scripts/mac-ci.sh', 'scripts/make-mac-icon.py', 'scripts/build-filters.cjs', 'scripts/build-classifier.cjs', 'scripts/export-mac-ci.cjs',
  'test/mac-config.cjs', '.github/workflows/mac.yml'];
const DIRS = ['src', 'assets', 'mac'];
const FORBIDDEN = [/(^|\/)private(\/|$)/i, /(^|\/)evidence(\/|$)/i, /(^|\/)android(\/|$)/i, /(^|\/)\.env/i, /\.(jks|keystore|p12|pfx|pem|key|mobileprovision|p8)$/i, /(^|\/)node_modules(\/|$)/];
// Built from pieces so this file does not match its own scan.
const SECRET_TEXT = new RegExp(['-----BEGIN [A-Z ]*PRIV' + 'ATE KEY-----', 'store' + 'Password', 'key' + 'Password', 'gh' + 'p_[A-Za-z0-9]{20,}', 'AK' + 'IA[0-9A-Z]{16}'].join('|'));

function walk(dir, out = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir + '/' + e.name;
    if (e.isDirectory()) walk(rel, out); else if (e.isFile()) out.push(rel);
  }
  return out;
}

function exportTo(outDir) {
  const list = [...FILES, ...DIRS.flatMap(d => walk(d))];
  fs.rmSync(outDir, { recursive: true, force: true });
  const manifest = [];
  for (const rel of list) {
    if (FORBIDDEN.some(r => r.test(rel))) throw Error('refusing to export ' + rel);
    const buf = fs.readFileSync(path.join(ROOT, rel));
    if (!/\.(bin|png)$/.test(rel) && !rel.startsWith('assets/lists/') && SECRET_TEXT.test(buf.toString('utf8'))) throw Error('secret-looking text in ' + rel);
    fs.mkdirSync(path.dirname(path.join(outDir, rel)), { recursive: true });
    fs.writeFileSync(path.join(outDir, rel), buf);
    manifest.push({ file: rel, bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') });
  }
  fs.writeFileSync(path.join(outDir, '.gitignore'), ['node_modules/', 'dist/', 'evidence/', '*.log', ''].join('\n'));
  fs.writeFileSync(path.join(outDir, 'README.md'), [
    '# ToolsKo Browser — macOS build',
    '',
    'ToolsKo.com · Instant Results. Privacy First. · 100+ Free Toolkit and Library of Knowledge',
    '',
    'Source of the ToolsKo Browser desktop app (Electron, MPL-2.0) plus the GitHub Actions workflow that builds it for macOS.',
    'Downloads and install steps: https://toolsko.com/browser',
    '',
    '- Build: Actions tab → "macOS build" → Run workflow. The workflow runs `scripts/mac-ci.sh` on a GitHub macOS runner,',
    '  builds Apple silicon (arm64) and Intel (x64) apps, ad-hoc signs them, runs a self-check and a launch test, and keeps',
    '  the .dmg/.zip files as a workflow artifact for 14 days. Nothing is published automatically.',
    '- The app is not yet signed with an Apple Developer ID or notarized, so macOS asks the user to approve it once',
    '  (System Settings → Privacy & Security → Open Anyway).',
    '- Filters are bundled and SHA-256 checked (EasyList, EasyPrivacy, uBlock Origin filters and scriptlets); the app never',
    '  downloads filters by itself. Filters do not block every ad or tracker. See PRIVACY.md and THIRD-PARTY-NOTICES.md.',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(outDir, 'EXPORT-MANIFEST.json'), JSON.stringify({ exportedAt: new Date().toISOString(), files: manifest }, null, 2));
  return manifest;
}

if (require.main === module) {
  const out = path.resolve(process.argv[2] || path.join(ROOT, 'dist/mac-ci-repo'));
  const m = exportTo(out);
  console.log(JSON.stringify({ out, files: m.length, bytes: m.reduce((a, f) => a + f.bytes, 0) }));
}
module.exports = { FILES, DIRS, FORBIDDEN, exportTo };

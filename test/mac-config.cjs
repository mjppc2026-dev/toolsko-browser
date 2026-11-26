'use strict';
// macOS edition checks that run anywhere (Windows, CI): build config, icon, menu, filters, CI workflow, export hygiene.
// They do NOT prove the app runs on a Mac; scripts/mac-ci.sh does the real launch on a macOS machine.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const results = [];
const check = (name, fn) => { try { fn(); results.push({ name, pass: true }); } catch (e) { results.push({ name, pass: false, error: e.message }); } };

check('package.json: macOS dir build for arm64 + x64, no signing identity, icon set', () => {
  const p = JSON.parse(read('package.json'));
  const m = p.build.mac;
  assert.deepEqual(m.target, [{ target: 'dir', arch: ['arm64', 'x64'] }]);
  assert.equal(m.identity, null, 'no Developer ID yet: ad-hoc signing happens in scripts/mac-ci.sh');
  assert.equal(m.icon, 'mac/icon-1024.png');
  assert.equal(p.build.appId, 'com.toolsko.browser');
  assert.equal(p.build.productName, 'ToolsKo Browser');
  for (const f of p.build.files) assert.ok(!/private|evidence|android|\.env/i.test(f), 'packaged files must not include ' + f);
});

check('mac icon is a 1024x1024 PNG', () => {
  const b = fs.readFileSync(path.join(ROOT, 'mac/icon-1024.png'));
  assert.equal(b.subarray(1, 4).toString(), 'PNG');
  assert.equal(b.readUInt32BE(16), 1024); assert.equal(b.readUInt32BE(20), 1024);
});

check('main.cjs: macOS app menu with Edit roles + Quit, no menu shortcut that closes the window', () => {
  const src = read('src/main.cjs');
  new (require('node:vm').Script)(src);
  const i = src.indexOf("if(process.platform==='darwin')Menu.setApplicationMenu(");
  assert.ok(i > 0, 'darwin menu present');
  const menu = src.slice(i, src.indexOf('\n', i));
  for (const r of ['copy', 'paste', 'cut', 'selectAll', 'undo', 'quit']) assert.ok(menu.includes("role:'" + r + "'"), r);
  assert.ok(!/role:'close'|accelerator/.test(menu), 'Cmd+W must stay "close tab" (before-input-event), not close the window');
  assert.ok(src.includes("ctrl=input.control||input.meta"), 'Cmd works for the tab shortcuts');
  assert.ok(src.includes("Download ToolsKo Browser again from toolsko.com/browser."), 'mac error text does not mention the Microsoft Store');
  for (const s of ["'disable-background-networking'", "cache:false", "certificate-error", "'Sec-GPC'", "devTools:false", "--self-check"]) assert.ok(src.includes(s), s);
});

check('bundled filters intact and still block ads; YouTube scriptlets present', () => {
  const { FiltersEngine, Request } = require('@ghostery/adblocker');
  const meta = JSON.parse(read('assets/filters.json'));
  const bin = fs.readFileSync(path.join(ROOT, 'assets/blocker.bin'));
  assert.equal(crypto.createHash('sha256').update(bin).digest('hex'), meta.sha256);
  const e = FiltersEngine.deserialize(bin);
  assert.equal(e.match(Request.fromRawDetails({ url: 'https://googleads.g.doubleclick.net/pagead/ads', sourceUrl: 'https://news.example', type: 'script' })).match, true);
  assert.equal(e.match(Request.fromRawDetails({ url: 'https://example.com/main.js', sourceUrl: 'https://example.com', type: 'script' })).match, false);
  assert.ok(meta.youtubeScriptlets >= 5);
  for (const s of meta.sources) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'assets/lists', s.file))).digest('hex'), s.sha256, s.file);
});

check('CI workflow: manual start only, read-only token, no secrets, artifact only', () => {
  const y = read('.github/workflows/mac.yml');
  assert.match(y, /^on:\n {2}workflow_dispatch:\n/m);
  assert.ok(!/\bpush:|pull_request|schedule:/.test(y), 'no automatic triggers');
  assert.match(y, /permissions:\n {2}contents: read/);
  assert.ok(!/secrets\.|APPLE_|notary|gh release|softprops/i.test(y.replace(/^#.*$/gm, '')), 'no secrets / publishing');
  assert.match(y, /runs-on: macos-(latest|1[5-9]|2[0-9])[^0-9]/);
  assert.match(y, /bash scripts\/mac-ci\.sh/);
});

check('mac-ci.sh: ad-hoc signing only, smoke tests, checksums', () => {
  const s = read('scripts/mac-ci.sh');
  assert.ok(s.includes('codesign --force --sign - "$APP"'));
  assert.ok(!/notarytool|Developer ID Application|security import|altool/.test(s));
  for (const t of ['--self-check', 'screencapture', 'spctl --assess', 'hdiutil create', 'ditto -c -k', 'shasum -a 256', 'arch -x86_64']) assert.ok(s.includes(t), t);
});

check('export list contains no private/signing material', () => {
  const { FILES, DIRS, FORBIDDEN } = require('../scripts/export-mac-ci.cjs');
  for (const f of [...FILES, ...DIRS]) assert.ok(!FORBIDDEN.some(r => r.test(f)), f);
  assert.ok(!DIRS.includes('android') && !DIRS.includes('private') && !DIRS.includes('evidence'));
});

const failed = results.filter(r => !r.pass);
console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length, results }, null, 2));
process.exit(failed.length ? 1 : 0);

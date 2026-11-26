'use strict';
// Builds the bundled, integrity-checked filter engines for both ToolsKo Browser editions.
//
//   node scripts/build-filters.cjs            download the latest lists, then build
//   node scripts/build-filters.cjs --offline  rebuild from the lists already in assets/lists (hashes re-checked)
//
// Lists (all bundled; the browser never downloads filters at runtime):
//   EasyList, EasyPrivacy                          network blocking + element hiding
//   uBlock filters, uBlock quick fixes, unbreak    video-ad scriptlets (YouTube etc.), anti-adblock fixes, breakage fixes
//   uBlock Origin scriptlet resources (Ghostery build) the code the +js(...) rules run, and redirect stubs (e.g. IMA SDK)
//
// Outputs:
//   assets/blocker.bin + assets/filters.json                              Windows (Chromium env)
//   android/app/src/main/assets/blocker/blocker.bin + filters.json        Android (Gecko env)
//   android/app/src/main/assets/blocker/video-main-N.js                   Android: YouTube scriptlets, run in the page before its scripts
//   assets/lists/* and android/.../blocker/lists/*                        the exact source text, for licences and audit
// The browser refuses to use a .bin or video-main-N.js that does not match the sha256 in its filters.json.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { FiltersEngine } = require('@ghostery/adblocker');
const { VIDEO_HOSTS, counterSource } = require('../src/video-ads.cjs');

const ROOT = path.resolve(__dirname, '..');
const WIN = path.join(ROOT, 'assets'), AND = path.join(ROOT, 'android/app/src/main/assets/blocker');
const LISTS = path.join(WIN, 'lists');
const ENGINE = 'Ghostery ' + require('@ghostery/adblocker/package.json').version;
const UBO = 'https://ublockorigin.github.io/uAssets/filters/';
const SOURCES = [
  { file: 'easylist.txt', url: 'https://easylist.to/easylist/easylist.txt', license: 'GPL-3.0-or-later / CC BY-SA 3.0 (EasyList)' },
  { file: 'easyprivacy.txt', url: 'https://easylist.to/easylist/easyprivacy.txt', license: 'GPL-3.0-or-later / CC BY-SA 3.0 (EasyList)' },
  { file: 'ublock-filters.txt', url: UBO + 'filters.txt', license: 'GPL-3.0 (uBlock Origin uAssets)' },
  { file: 'ublock-quick-fixes.txt', url: UBO + 'quick-fixes.txt', license: 'GPL-3.0 (uBlock Origin uAssets)' },
  { file: 'ublock-unbreak.txt', url: UBO + 'unbreak.txt', license: 'GPL-3.0 (uBlock Origin uAssets)' },
  { file: 'ublock-resources.json', url: 'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets/ublock-origin/resources.json', license: 'GPL-3.0 (uBlock Origin scriptlets, packaged by Ghostery)' },
];
// uBlock Origin "!#if" switches for each engine. HTML filtering stays off, so the scriptlet versions of the YouTube rules are used on both.
const ENVS = {
  windows: { env_chromium: true, cap_html_filtering: false, cap_user_stylesheet: true },
  android: { env_firefox: true, env_mobile: true, cap_html_filtering: false, cap_user_stylesheet: true },
};
const CONFIG = { loadCosmeticFilters: true, loadNetworkFilters: true, loadPreprocessors: true, loadExtendedSelectors: false, enableHtmlFiltering: false, enableCompression: true, loadGenericCosmeticsFilters: true };

const NL = String.fromCharCode(10);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
function fetchText(url) {
  return new Promise((resolve, reject) => {
    const req = require('node:https').get(url, { headers: { 'User-Agent': 'ToolsKo-Browser-Filter-Build/0.3' } }, res => {
      if (res.statusCode !== 200) { res.resume(); reject(Error('Filter source HTTP ' + res.statusCode + ' ' + url)); return; }
      let size = 0; const chunks = [];
      res.on('data', b => { size += b.length; if (size > 12 * 1024 * 1024) req.destroy(Error('Filter source too large')); else chunks.push(b); });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); res.on('error', reject);
    });
    req.setTimeout(30000, () => req.destroy(Error('Filter download timeout ' + url))); req.on('error', reject);
  });
}
function checkShape(file, text) {
  if (text.length < 10000 || text.length > 12 * 1024 * 1024) throw Error(file + ': unexpected size ' + text.length);
  if (file.endsWith('.json')) { const j = JSON.parse(text); if (!Array.isArray(j.scriptlets) || j.scriptlets.length < 50 || !Array.isArray(j.redirects)) throw Error(file + ': not a scriptlet resources file'); return; }
  if (!/^(\[Adblock|! Title:)/m.test(text.slice(0, 400))) throw Error(file + ': not a filter list');
}

(async () => {
  const offline = process.argv.includes('--offline');
  fs.mkdirSync(LISTS, { recursive: true });
  const texts = {}, records = [];
  const previous = offline ? JSON.parse(fs.readFileSync(path.join(WIN, 'filters.json'), 'utf8')) : null;
  for (const s of SOURCES) {
    let text;
    if (offline) {
      text = fs.readFileSync(path.join(LISTS, s.file), 'utf8');
      const rec = previous.sources.find(r => r.file === s.file);
      if (!rec || rec.sha256 !== sha(text)) throw Error('--offline: ' + s.file + ' does not match the recorded sha256');
    } else {
      text = await fetchText(s.url);
      fs.writeFileSync(path.join(LISTS, s.file), text);
    }
    checkShape(s.file, text);
    texts[s.file] = text;
    const modified = (text.match(/^! Last modified:\s*(.+)$/m) || [])[1] || null;
    records.push({ file: s.file, url: s.url, license: s.license, lastModified: modified, sha256: sha(text) });
  }
  const builtAt = offline ? previous.builtAt : new Date().toISOString();
  const all = SOURCES.filter(s => s.file.endsWith('.txt')).map(s => texts[s.file]).join('\n');
  const summary = {};
  for (const [edition, env] of Object.entries(ENVS)) {
    const engine = FiltersEngine.parse(all, CONFIG);
    engine.updateEnv(new Map(Object.entries(env)));
    if (!engine.updateResources(texts['ublock-resources.json'], sha(texts['ublock-resources.json']))) throw Error('Scriptlet resources were not loaded');
    const data = engine.serialize();
    // Self-check on the serialized form: YouTube must get its ad-removal scriptlets.
    const back = FiltersEngine.deserialize(data);
    const yt = back.getCosmeticsFilters({ url: 'https://www.youtube.com/watch?v=x', hostname: 'www.youtube.com', domain: 'youtube.com', getBaseRules: false, getInjectionRules: true, getExtendedRules: false, getRulesFromHostname: true, getRulesFromDOM: false });
    if (yt.scripts.length < 5 || !/adPlacements/.test(yt.scripts.join('\n'))) throw Error(edition + ': YouTube video-ad scriptlets missing from the engine');
    const dir = edition === 'windows' ? WIN : AND;
    const meta = {
      builtAt, engine: ENGINE, edition, env, networkFiltering: true, cosmeticFiltering: true, scriptlets: true,
      sources: records, sha256: sha(data), youtubeScriptlets: yt.scripts.length,
    };
    if (edition === 'android') {
      // GeckoView has no synchronous way to run a code string in the page, so the YouTube scriptlets are prebuilt into
      // one file that the extension registers as a document_start MAIN-world content script for the YouTube hosts only.
      const bodies = [], index = {};
      for (const host of VIDEO_HOSTS) {
        const domain = host.split('.').slice(-2).join('.');
        const r = back.getCosmeticsFilters({ url: 'https://' + host + '/', hostname: host, domain, getBaseRules: false, getInjectionRules: true, getExtendedRules: false, getRulesFromHostname: true, getRulesFromDOM: false });
        const key = JSON.stringify(r.scripts); let i = bodies.indexOf(key); if (i < 0) { bodies.push(key); i = bodies.length - 1; } index[host] = i;
      }
      // One file per distinct rule set, so a page only parses the rules for its own host.
      for (const old of fs.readdirSync(AND)) if (/^video-main(-\d+)?\.js$/.test(old)) fs.rmSync(path.join(AND, old));
      meta.videoMain = [];
      bodies.forEach((body, i) => {
        const hosts = Object.keys(index).filter(h => index[h] === i), file = 'video-main-' + i + '.js';
        const main = ["'use strict';", "// Generated by scripts/build-filters.cjs from the bundled uBlock Origin lists (GPL-3.0). Do not edit.", "// Runs in the page (MAIN world) at document_start on: " + hosts.join(", "),
          "(()=>{if(" + JSON.stringify(hosts) + ".indexOf(location.hostname)<0)return;", counterSource(), ...JSON.parse(body).map(x => "try{" + x + NL + "}catch(e){}"), "})();", ""].join(NL);
        fs.writeFileSync(path.join(AND, file), main);
        meta.videoMain.push({ file, hosts, sha256: sha(main), bytes: Buffer.byteLength(main) });
      });
      fs.mkdirSync(path.join(AND, 'lists'), { recursive: true });
      for (const s of SOURCES) fs.writeFileSync(path.join(AND, 'lists', s.file), texts[s.file]);
      for (const old of ['easylist.txt', 'easyprivacy.txt']) fs.rmSync(path.join(AND, old), { force: true }); // moved into lists/
    }
    fs.writeFileSync(path.join(dir, 'blocker.bin'), data);
    fs.writeFileSync(path.join(dir, 'filters.json'), JSON.stringify(meta, null, 2));
    summary[edition] = { bytes: data.length, sha256: meta.sha256, youtubeScriptlets: yt.scripts.length, videoMain: meta.videoMain?.map(v => v.file + ' ' + v.bytes + ' ' + v.hosts.join(',')) };
  }
  for (const old of ['easylist.txt', 'easyprivacy.txt']) fs.rmSync(path.join(WIN, old), { force: true }); // moved into assets/lists/
  console.log(JSON.stringify({ builtAt, offline, sources: records.map(r => r.file + ' ' + (r.lastModified || '') + ' ' + r.sha256.slice(0, 12)), summary }, null, 2));
  console.log('No runtime list downloads: rebuild and release a new version to update filters.');
})().catch(e => { console.error(e.message); process.exitCode = 1; });

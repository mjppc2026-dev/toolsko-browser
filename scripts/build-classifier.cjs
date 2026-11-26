'use strict';
// Builds assets/classifier.bin: an EasyPrivacy-only engine used ONLY to label blocked requests in the protection report
// ("Tracker" when EasyPrivacy matches, otherwise "Ad" from EasyList). Blocking itself still uses blocker.bin.
// Input is the already-bundled assets/lists/easyprivacy.txt, verified against filters.json before use (no network access).
// Run: node scripts/build-classifier.cjs
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { FiltersEngine } = require('@ghostery/adblocker');
const dir = path.resolve(__dirname, '../assets');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const filters = JSON.parse(fs.readFileSync(path.join(dir, 'filters.json'), 'utf8'));
const record = filters.sources.find(s => s.file === 'easyprivacy.txt');
const text = fs.readFileSync(path.join(dir, 'lists/easyprivacy.txt'), 'utf8');
if (!record || sha(text) !== record.sha256) throw Error('easyprivacy.txt does not match filters.json');
const data = FiltersEngine.parse(text, { loadCosmeticFilters: false, enableCompression: true }).serialize();
fs.writeFileSync(path.join(dir, 'classifier.bin'), data);
fs.writeFileSync(path.join(dir, 'classifier.json'), JSON.stringify({
  builtAt: new Date().toISOString(), purpose: 'Labels blocked requests as Tracker (EasyPrivacy) or Ad (EasyList) in the protection report. Not used for blocking.',
  source: { file: 'easyprivacy.txt', sha256: record.sha256 }, sha256: sha(data)
}, null, 2));
console.log('classifier.bin', data.length, 'bytes');
// The Android extension carries the same classifier.
for (const f of ['classifier.bin', 'classifier.json']) fs.copyFileSync(path.join(dir, f), path.resolve(__dirname, '../android/app/src/main/assets/blocker', f));

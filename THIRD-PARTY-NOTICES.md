# Third-party notices

## Release 0.3.0 (Android and Windows): uBlock Origin filters and scriptlets

Both editions bundle, unmodified, these filter sources (exact text, source URL, retrieval date and SHA-256 in assets/lists, android/app/src/main/assets/blocker/lists and each filters.json):
- EasyList and EasyPrivacy, https://easylist.to/ (dual licensed GPL-3.0-or-later / CC BY-SA 3.0).
- uBlock Origin filter lists "uBlock filters", "uBlock filters – Quick fixes" and "uBlock filters – Unbreak", https://github.com/uBlockOrigin/uAssets (GPL-3.0).
- uBlock Origin scriptlet and redirect resources as packaged by Ghostery (ublock-origin/resources.json in https://github.com/ghostery/adblocker), originally from https://github.com/gorhill/uBlock (GPL-3.0).
These lists and scriptlets are separate data/script works aggregated with the MPL-2.0 browser; their full source text ships inside the app and in the source download, and their GPL-3.0 terms apply to them (https://www.gnu.org/licenses/gpl-3.0.txt). android/.../video-main-N.js files are generated mechanically from those scriptlets by scripts/build-filters.cjs. ToolsKo Browser is not affiliated with or endorsed by uBlock Origin, EasyList or Ghostery.
Since 0.3.0, element-hiding and scriptlet rules are applied inside pages (Windows: sandboxed preload; Android: extension content scripts). This replaces the earlier "network filtering only" statements below for 0.3.0 and later.

## Android release 0.1.0

Mozilla GeckoView 160.0.20261116130455 is distributed unmodified under MPL 2.0 and the bundled third-party terms. Exact corresponding Mozilla source revision: https://hg.mozilla.org/releases/mozilla-release/rev/b1145b0710192f716be5f59f5b2dfeed650d5294 . Source archive: https://hg.mozilla.org/releases/mozilla-release/archive/b1145b0710192f716be5f59f5b2dfeed650d5294.tar.gz . The GeckoView Java source artifact is https://maven.mozilla.org/maven2/org/mozilla/geckoview/geckoview/160.0.20261116130455/geckoview-160.0.20261116130455-sources.jar . Mozilla and native codec component licenses are retained in the engine's built-in about:license material and the source tree toolkit/content/license.html. This distribution does not modify the engine or its linked codec libraries.

The Android app bundles a browser-targeted build of Ghostery's pure filtering library with its dependencies. Their original package source and license files are in third-party-source in the companion source download; preferred upstream source is at https://github.com/ghostery/adblocker (version 2.20.3, exact npm package-lock integrity pins). We modify only application integration and generated bundling, not the upstream library. Mozilla and Ghostery MPL-covered source remains available under MPL 2.0, regardless of this application's binary delivery.

AndroidX libraries are Apache 2.0; Kotlin standard library is Apache 2.0. Resolved Android dependency versions are included in the companion source download. Original Maven source artifacts are available from Google's Android Maven repository and Maven Central. Android build tools and esbuild-wasm (MIT) are build-time tools, not application runtimes.

EasyList and EasyPrivacy source lists and their original license headers are included in android/app/src/main/assets/blocker. Their source, checksums and retrieval date are recorded in filters.json. Network filtering is enabled; cosmetic page modification is not enabled. No acceptable-ads allowlist is added.

ToolsKo application source is provided under MPL 2.0 in the companion source ZIP at https://toolsko.com/browser . Application signing keys and passwords are not part of source. A source build must use the builder's own signing identity and cannot replace the official signed app without uninstalling it.

## Unreleased Windows prototype

Electron 45.4.1 / Chromium and their bundled components retain the licenses shipped with the runtime. Electron is MIT licensed; Chromium includes multiple third-party licenses. Keep the runtime LICENSE/LICENSES.chromium.html files with any distribution.

Ghostery adblocker 2.20.3 and its Electron adapter are MPL-2.0. Source and license: https://github.com/ghostery/adblocker . This application is not endorsed by Ghostery.

EasyList and EasyPrivacy are bundled as network-filter input. Original list headers, source text, source URLs and build hashes are retained in assets/easylist.txt, assets/easyprivacy.txt and assets/filters.json. Their upstream licensing and notices apply; see https://easylist.to/ . Cosmetic/preload injection is disabled in this implementation.

Public suffix parsing uses tldts-experimental and its included license, https://github.com/remusao/tldts . Node/npm package licenses must accompany any installer. Source and package-lock.json will accompany any MPL distribution.

Firefox and DuckDuckGo are referenced for user-requested interaction/privacy goals only. ToolsKo Browser is a separate application and uses no Firefox or DuckDuckGo branding assets or proprietary code.

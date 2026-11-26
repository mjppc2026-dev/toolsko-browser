# ToolsKo Browser — macOS build

ToolsKo.com · Instant Results. Privacy First. · 100+ Free Toolkit and Library of Knowledge

Source of the ToolsKo Browser desktop app (Electron, MPL-2.0) plus the GitHub Actions workflow that builds it for macOS.
Downloads and install steps: https://toolsko.com/browser

- Build: Actions tab → "macOS build" → Run workflow. The workflow runs `scripts/mac-ci.sh` on a GitHub macOS runner,
  builds Apple silicon (arm64) and Intel (x64) apps, ad-hoc signs them, runs a self-check and a launch test, and keeps
  the .dmg/.zip files as a workflow artifact for 14 days. Nothing is published automatically.
- The app is not yet signed with an Apple Developer ID or notarized, so macOS asks the user to approve it once
  (System Settings → Privacy & Security → Open Anyway).
- Filters are bundled and SHA-256 checked (EasyList, EasyPrivacy, uBlock Origin filters and scriptlets); the app never
  downloads filters by itself. Filters do not block every ad or tracker. See PRIVACY.md and THIRD-PARTY-NOTICES.md.

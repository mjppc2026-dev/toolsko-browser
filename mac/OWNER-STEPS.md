# Mac version: what the owner clicks (free route, no Apple account)

Decision 2026-11-26 (owner): free Mac route now, as an unsigned (ad-hoc signed) Electron build from a free cloud Mac,
downloaded from toolsko.com/browser with the one-time "Open Anyway" step. Clear install steps for Mac, iPhone/iPad and Android.

Claude doesn't create accounts or type passwords. These steps are the owner's (about 10 minutes):

1. **GitHub account (free):** go to https://github.com/signup and sign up with your own email and password. Turn on two-factor sign-in when GitHub asks.
2. **New repository:** click **+ → New repository**.
   - Name: `toolsko-browser`
   - Visibility: **Public**. Public repos get unlimited free macOS build minutes. The source is already public on toolsko.com (MPL-2.0 source zip). No passwords or signing keys are in it: `scripts/export-mac-ci.cjs` refuses `private/`, keys and `.env` files.
   - Leave "Add a README" **unticked**. Click **Create repository**.
3. **Tell Claude the repository address** (e.g. `https://github.com/YOUR-NAME/toolsko-browser`) and say **yes, push it**.
   Claude runs `node scripts/export-mac-ci.cjs` and pushes only that clean folder (38 files, about 11 MB). The first push opens a GitHub sign-in window from Windows (Git Credential Manager). **You** sign in there.
4. **Run the build:** on the repo page, open **Actions**. If GitHub asks, click "I understand my workflows, go ahead and enable them". Then click **macOS build → Run workflow → Run workflow**. It takes about 10–20 minutes.
5. When it shows a green check, open the run and download **toolsko-browser-macos** under *Artifacts*. Save the zip in Downloads and tell Claude.
   Claude checks the files against the run's report (`mac-ci-report.json`, SHA256SUMS.txt), then prepares the website. **Nothing goes live until you see it and say yes.**

What the cloud build tests: the app builds for Apple silicon and Intel, the ad-hoc signature is valid, the self-check passes (filters SHA-256, engine versions, private session), a real window opens and stays open for 25 seconds (screenshot), and the app quits.
What it can't test: the "Open Anyway" clicks and real browsing (YouTube, Erase, downloads) on a real Mac. If you or a friend has a Mac, a 5-minute test before publishing is strongly recommended.

Later (optional, USD 99/yr Apple Developer Program): with a Developer ID the app can be signed and notarized, and the "Open Anyway" step goes away. The same account is needed for any iPhone/iPad version (see apple/PLAN-IOS-MAC.md).

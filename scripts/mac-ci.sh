#!/bin/bash
# Runs on a macOS CI machine (GitHub Actions macos-latest / Apple silicon). Not for Windows.
# 1. Builds ToolsKo Browser.app for Apple silicon (arm64) and Intel (x64) with electron-builder (no Apple account).
# 2. Ad-hoc signs each app (no Developer ID: users must use "Open Anyway" once; see toolsko.com/browser).
# 3. Smoke tests: codesign verify, --self-check (filters integrity, engine versions), real window launch + screenshot,
#    Gatekeeper assessment of a quarantined copy (expected: rejected, because the app is not notarized).
# 4. Packs a .dmg and a .zip per architecture and writes SHA-256 sums + a JSON report to dist/mac-release/.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
OUT=dist/mac-release
rm -rf "$OUT" && mkdir -p "$OUT/screens"
REPORT="$OUT/mac-ci-report.json"
echo '{}' > "$REPORT"
limit() { perl -e 'alarm shift; exec @ARGV' "$@"; }   # run a command with a time limit (macOS has no timeout(1))
# Any failure shows up as a GitHub annotation on the run page, even when the step log is too long to display.
STEP=setup
trap 'echo "::error::mac-ci.sh failed in step [$STEP] at line $LINENO: $BASH_COMMAND"' ERR
add() { node -e "const f='$REPORT';const r=require('fs');const j=JSON.parse(r.readFileSync(f));j[process.argv[1]]=JSON.parse(process.argv[2]);r.writeFileSync(f,JSON.stringify(j,null,2));" "$1" "$2"; }

npm ci
node test/mac-config.cjs
npx electron-builder --mac dir --arm64 --x64 --publish never

# JS goes in single quotes and values in argv: macOS bash 3.2 brace-expands {a,b} inside "$(... "...")" nesting.
HOST=$(node -e 'const os=require("os");console.log(JSON.stringify({macos:require("child_process").execSync("sw_vers -productVersion").toString().trim(),arch:os.arch(),cpu:os.cpus()[0].model}))')
add host "$HOST"

for ARCH in arm64 x64; do
  DIR=dist/mac-arm64; [ "$ARCH" = x64 ] && DIR=dist/mac
  APP="$DIR/ToolsKo Browser.app"
  test -d "$APP" || { echo "missing $APP"; exit 1; }
  EXE="$APP/Contents/MacOS/ToolsKo Browser"
  RUN=""; [ "$ARCH" = x64 ] && RUN="arch -x86_64"   # Intel build runs under Rosetta 2 on the Apple-silicon runner

  # Ad-hoc signature, inside-out (frameworks/helpers first), so Apple silicon will run it.
  STEP="$ARCH: ad-hoc sign"; echo "== $STEP"
  find "$APP/Contents/Frameworks" -depth \( -name "*.dylib" -o -name "*.so" -o -name "*.node" \) -exec codesign --force --sign - {} \; 2>/dev/null || true
  # Loose executables inside frameworks (chrome_crashpad_handler, app_shim_loader, Squirrel ShipIt). The Intel (x64) Electron
  # download ships them unsigned, and signing a framework bundle does not sign them.
  find "$APP/Contents/Frameworks" -type f -perm -u+x ! -path "*/_CodeSignature/*" -print0 | while IFS= read -r -d '' F; do
    if file -b "$F" | grep -q 'Mach-O'; then
      # Not fatal here: the bundle signing + strict verify below decide. Report what failed so the run page shows it.
      if ! MSG=$(codesign --force --sign - "$F" 2>&1); then echo "::warning::$ARCH codesign ${F#"$APP"/}: $(echo "$MSG" | tr '\n' ' ')"; fi
    fi
  done
  find "$APP/Contents/Frameworks" -depth -name "*.framework" -exec codesign --force --sign - {} \;
  find "$APP/Contents/Frameworks" -depth -name "*.app" -exec codesign --force --sign - {} \;
  codesign --force --sign - "$APP"
  if ! VMSG=$(codesign --verify --deep --strict --verbose=1 "$APP" 2>&1); then
    echo "::error::$ARCH codesign verify: $(echo "$VMSG" | tail -6 | tr '\n' ' ')"; exit 1
  fi
  SIGN=$(codesign -dv "$APP" 2>&1 | grep -E '^(Signature|Identifier|Format)=' | tr '\n' ';')
  MINOS=$(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' "$APP/Contents/Info.plist" 2>/dev/null || echo unknown)
  BINARCH=$(lipo -archs "$EXE")

  # Self-check: filters sha256 verified, engine versions, non-persistent session.
  STEP="$ARCH: self-check"; echo "== $STEP"
  $RUN "$EXE" --self-check >"$OUT/selfcheck-$ARCH.log" 2>&1 || true
  SELF=$( (grep '^{' "$OUT/selfcheck-$ARCH.log" || true) | tail -1)
  if ! echo "$SELF" | node -e "const j=JSON.parse(require('fs').readFileSync(0));if(!j.filterIntegrity||j.sessionPersistent||!j.packaged||j.youtubeScriptlets<5)process.exit(1)"; then
    echo "::error::$ARCH self-check failed. Output:"; tail -40 "$OUT/selfcheck-$ARCH.log"; exit 1
  fi

  # Real launch: window opens, process stays up for 25 s, screenshot, then quit via an Apple Event (falls back to SIGTERM).
  STEP="$ARCH: launch test"; echo "== $STEP"
  $RUN "$EXE" >"$OUT/launch-$ARCH.log" 2>&1 & PID=$!
  sleep 25
  ALIVE=false; kill -0 $PID 2>/dev/null && ALIVE=true
  WINDOWS=$(limit 10 osascript -e 'tell application "System Events" to count windows of (first process whose unix id is '"$PID"')' 2>/dev/null || echo "?")
  screencapture -x "$OUT/screens/launch-$ARCH.png" || true
  limit 15 osascript -e 'tell application id "com.toolsko.browser" to quit' 2>/dev/null || kill -TERM $PID 2>/dev/null || true
  for i in $(seq 1 15); do kill -0 $PID 2>/dev/null || break; sleep 1; done
  QUIT_OK=true; if kill -0 $PID 2>/dev/null; then QUIT_OK=false; kill $PID || true; fi
  LEFT=$( (ls -d "${TMPDIR:-/tmp}"/toolsko-browser-* 2>/dev/null || true) | wc -l | tr -d ' ')
  $ALIVE || { echo "::error::$ARCH app exited during launch test"; tail -60 "$OUT/launch-$ARCH.log"; exit 1; }
  STEP="$ARCH: package"; echo "== $STEP"

  # Package: drag-to-Applications DMG + zip (ditto keeps the signature and symlinks).
  NAME="ToolsKo-Browser-$VERSION-macOS-$ARCH"
  STAGE=$(mktemp -d); cp -R "$APP" "$STAGE/"; ln -s /Applications "$STAGE/Applications"
  for T in 1 2 3; do   # hdiutil sometimes reports "Resource busy" on CI machines; retry
    if hdiutil create -volname "ToolsKo Browser" -srcfolder "$STAGE" -ov -format UDZO "$OUT/$NAME.dmg" >/dev/null; then break; fi
    [ "$T" = 3 ] && { echo "::error::$ARCH hdiutil failed 3 times"; exit 1; }; sleep 10
  done
  ditto -c -k --sequesterRsrc --keepParent "$APP" "$OUT/$NAME.zip"

  # What a downloaded copy looks like to Gatekeeper (quarantined): expected "rejected" until a Developer ID + notarization.
  STEP="$ARCH: Gatekeeper check"; echo "== $STEP"
  Q=$(mktemp -d); ditto -x -k "$OUT/$NAME.zip" "$Q"
  xattr -w com.apple.quarantine "0081;$(printf %x $(date +%s));Safari;" "$Q/ToolsKo Browser.app"
  GK=$(spctl --assess --type execute -vv "$Q/ToolsKo Browser.app" 2>&1 | tr '\n' ' ' || true)
  xattr -cr "$Q/ToolsKo Browser.app"; AFTERX=$(xattr "$Q/ToolsKo Browser.app" | wc -l | tr -d ' ')

  ENTRY=$(node -e 'const a=process.argv;console.log(JSON.stringify({app:a[1],binaryArchs:a[2],minimumMacOS:a[3],signature:a[4],selfCheck:JSON.parse(a[5]),launch:{stayedRunning:a[6]==="true",windows:a[7],quitCleanly:a[8]==="true",tempFoldersLeft:+a[9]},gatekeeperQuarantined:a[10].trim(),xattrsAfterClear:+a[11]}))' "$NAME" "$BINARCH" "$MINOS" "$SIGN" "$SELF" "$ALIVE" "$WINDOWS" "$QUIT_OK" "$LEFT" "$GK" "$AFTERX")
  add "$ARCH" "$ENTRY"
done

( cd "$OUT" && shasum -a 256 *.dmg *.zip > SHA256SUMS.txt && cat SHA256SUMS.txt )
ls -la "$OUT"
cat "$REPORT"

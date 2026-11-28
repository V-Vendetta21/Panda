#!/usr/bin/env bash
# Check a packaged Panda macOS zip the way it reaches a user: unzip it like Finder does,
# inspect the bundle, then launch it through LaunchServices (as a double-click would),
# screenshot it and quit it with the standard Apple Event. Runs on a Mac (CI runner).
#
#   scripts/mac-package-check.sh Panda-0.3.1-mac-arm64.zip arm64 [out-dir]
#
# Exit status is non-zero if any packaged check fails. Gatekeeper's verdict is reported but
# only fails the run when STRICT_GATEKEEPER=1 (set it once Developer ID signing exists).
set -uo pipefail
ZIP="$1"
ARCH="$2" # arm64 | x64
OUT="${3:-$PWD/mac-check-$ARCH}"
mkdir -p "$OUT"
fail=0
ok() { echo "PASS: $*"; }
bad() { echo "FAIL: $*"; fail=1; }
note() { echo "NOTE: $*"; }
want=$([ "$ARCH" = x64 ] && echo x86_64 || echo arm64)

echo "== host: $(sw_vers -productName) $(sw_vers -productVersion), $(uname -m)"
DEST="$OUT/Applications"
rm -rf "$DEST" && mkdir -p "$DEST"
# ditto is what Archive Utility uses: keeps symlinks, permissions and extended attributes.
ditto -x -k "$ZIP" "$DEST" || bad "ditto couldn't extract $ZIP"
APP="$DEST/Panda.app"
[ -d "$APP" ] && ok "zip contains Panda.app" || { bad "no Panda.app in the zip"; exit 1; }

echo "== architecture"
for bin in "$APP/Contents/MacOS/Panda" \
  "$APP/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework" \
  "$APP/Contents/Frameworks/Panda Helper.app/Contents/MacOS/Panda Helper" \
  "$APP/Contents/Frameworks/Panda Helper (Renderer).app/Contents/MacOS/Panda Helper (Renderer)" \
  "$APP/Contents/Frameworks/Panda Helper (GPU).app/Contents/MacOS/Panda Helper (GPU)" \
  "$APP/Contents/Frameworks/Panda Helper (Plugin).app/Contents/MacOS/Panda Helper (Plugin)"; do
  a=$(lipo -archs "$bin" 2>/dev/null)
  [ "$a" = "$want" ] && ok "$(basename "$bin"): $a" || bad "$(basename "$bin"): '$a' (want $want)"
done
others=$(find "$APP" -name '*.node' -o -name '*.dylib' | while read -r f; do a=$(lipo -archs "$f" 2>/dev/null); [ -n "$a" ] && [ "$a" != "$want" ] && echo "$f ($a)"; done)
[ -z "$others" ] && ok "no native modules or dylibs for another architecture" || bad "wrong-arch binaries: $others"

echo "== bundle contents"
for r in resources/models/onnx-community/whisper-tiny.en/onnx/encoder_model_quantized.onnx resources/ort/ort-wasm-simd-threaded.asyncify.wasm resources/tray.png resources/icon.png app.asar; do
  [ -e "$APP/Contents/Resources/$r" ] && ok "has $r" || bad "missing $r"
done
plist="$APP/Contents/Info.plist"
[ "$(/usr/libexec/PlistBuddy -c 'Print :LSUIElement' "$plist" 2>/dev/null)" = true ] && ok "LSUIElement (menu bar app, no Dock icon)" || bad "LSUIElement missing"
/usr/libexec/PlistBuddy -c 'Print :NSMicrophoneUsageDescription' "$plist" >/dev/null 2>&1 && ok "NSMicrophoneUsageDescription present" || bad "no microphone usage description"
echo "   version $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$plist"), min macOS $(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' "$plist" 2>/dev/null)"

echo "== code signature"
codesign --verify --deep --strict --verbose=2 "$APP" >"$OUT/codesign-verify.txt" 2>&1 && ok "codesign --verify --deep --strict" || { bad "signature invalid"; sed 's/^/   /' "$OUT/codesign-verify.txt" | tail -5; }
codesign -dvv "$APP" >"$OUT/codesign-info.txt" 2>&1
auth=$(grep -E '^Authority=' "$OUT/codesign-info.txt" | head -1 | cut -d= -f2-)
sig=$(grep -E '^Signature=' "$OUT/codesign-info.txt" | cut -d= -f2-)
echo "   signed by: ${auth:-${sig:-none}}"
codesign -d --entitlements - --xml "$APP" 2>/dev/null >"$OUT/entitlements.xml"
grep -q 'com.apple.security.device.audio-input' "$OUT/entitlements.xml" && ok "microphone entitlement (push-to-talk under the hardened runtime)" || bad "no audio-input entitlement"
grep -qE '^CodeDirectory.*flags=.*runtime' "$OUT/codesign-info.txt" && ok "hardened runtime on" || note "hardened runtime off ($(grep -E '^CodeDirectory' "$OUT/codesign-info.txt" | grep -oE 'flags=[^ ]+'))"

echo "== fuses"
npx --yes @electron/fuses read --app "$APP" >"$OUT/fuses.txt" 2>&1
grep -E 'RunAsNode is Disabled' -q "$OUT/fuses.txt" && grep -E 'OnlyLoadAppFromAsar is Enabled' -q "$OUT/fuses.txt" && ok "fuses set (no run-as-Node, asar only)" || note "fuses not as configured: $(tr '\n' ' ' <"$OUT/fuses.txt" | head -c 300)"

echo "== Gatekeeper (what a downloaded copy meets)"
cp -R "$APP" "$OUT/quarantined.app"
xattr -w com.apple.quarantine "0081;$(printf %x "$(date +%s)");Safari;" "$OUT/quarantined.app"
gk=$(spctl --assess --type execute -vv "$OUT/quarantined.app" 2>&1)
echo "$gk" | sed 's/^/   /'
if echo "$gk" | grep -q 'accepted'; then ok "Gatekeeper accepts the downloaded app"
elif [ "${STRICT_GATEKEEPER:-0}" = 1 ]; then bad "Gatekeeper rejects the downloaded app"
else note "Gatekeeper rejects the downloaded app (expected without Developer ID + notarization)"; fi
rm -rf "$OUT/quarantined.app"

echo "== launch like Finder (LaunchServices), screenshot, quit"
pkill -x Panda 2>/dev/null
open "$APP" >"$OUT/open.txt" 2>&1 || bad "open failed: $(cat "$OUT/open.txt")"
up=0
for _ in $(seq 1 30); do sleep 1; pgrep -x Panda >/dev/null && { up=1; break; }; done
[ "$up" = 1 ] && ok "Panda started" || bad "Panda didn't start"
sleep 12
pgrep -x Panda >/dev/null && ok "still running after 12 s" || bad "Panda exited after starting"
procs=$(pgrep -fl 'Panda Helper' | wc -l | tr -d ' ')
[ "$procs" -ge 2 ] && ok "renderer/GPU helpers running ($procs)" || bad "only $procs helper processes"
screencapture -x "$OUT/launched.png" 2>/dev/null && ok "screenshot saved (menu bar icon, Island, character)" || note "screencapture unavailable"
crash=$(ls ~/Library/Logs/DiagnosticReports 2>/dev/null | grep -i panda | head -3)
[ -z "$crash" ] && ok "no crash reports" || bad "crash reports: $crash"
osascript -e 'tell application "Panda" to quit' >/dev/null 2>&1
gone=0
for _ in $(seq 1 15); do sleep 1; pgrep -x Panda >/dev/null || { gone=1; break; }; done
[ "$gone" = 1 ] && ok "quit cleanly via the standard Quit Apple Event" || { bad "still running after Quit"; pkill -x Panda; }

exit $fail

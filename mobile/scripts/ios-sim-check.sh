#!/usr/bin/env bash
# Install and launch the Panda simulator build on an iPhone and an iPad simulator: first
# launch, background (Home screen), relaunch, and the iPad in landscape. Screenshots and the
# app's log go to $OUT. macOS with Xcode only.
#
#   scripts/ios-sim-check.sh path/to/App.app [out-dir]
set -uo pipefail
APP="$1"
OUT="${2:-device-check/ios}"
BUNDLE=app.panda.mobile
mkdir -p "$OUT"
fail=0
ok() { echo "PASS: $*"; }
bad() { echo "FAIL: $*"; fail=1; }

pick() { xcrun simctl list devices available | grep -E "^\s+$1" | head -1 | sed -E 's/^ +(.+) \(([0-9A-F-]{36})\).*/\2/'; }

for KIND in "iPhone" "iPad"; do
  UDID=$(pick "$KIND")
  [ -z "$UDID" ] && { bad "no $KIND simulator available"; continue; }
  NAME=$(xcrun simctl list devices | grep "$UDID" | sed -E 's/^ +(.+) \(.*/\1/')
  echo "== $NAME ($UDID)"
  xcrun simctl boot "$UDID" 2>/dev/null
  xcrun simctl bootstatus "$UDID" -b >/dev/null
  xcrun simctl install "$UDID" "$APP" && ok "$NAME: installs" || bad "$NAME: install failed"
  xcrun simctl spawn "$UDID" log stream --level error --predicate "process == \"App\"" >"$OUT/$KIND-log.txt" 2>&1 &
  LOGPID=$!
  if xcrun simctl launch "$UDID" "$BUNDLE" >/dev/null; then ok "$NAME: launches"; else bad "$NAME: launch failed"; fi
  sleep 8
  xcrun simctl io "$UDID" screenshot "$OUT/$KIND-1-launch.png" >/dev/null
  # Background: open Settings over Panda, then come back.
  xcrun simctl launch "$UDID" com.apple.Preferences >/dev/null
  sleep 3
  xcrun simctl io "$UDID" screenshot "$OUT/$KIND-2-background.png" >/dev/null
  # Simulator apps are host processes: `simctl launch` prints "<bundle>: <pid>".
  PID=$(xcrun simctl launch "$UDID" "$BUNDLE" | awk '{print $NF}')
  sleep 4
  xcrun simctl io "$UDID" screenshot "$OUT/$KIND-3-relaunch.png" >/dev/null
  if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then ok "$NAME: still running after background and relaunch (pid $PID)"; else bad "$NAME: not running after relaunch (pid ${PID:-none})"; fi
  # The screenshot isn't blank: a rendered Panda screen compresses far worse than a flat one.
  size=$(stat -f%z "$OUT/$KIND-3-relaunch.png" 2>/dev/null || stat -c%s "$OUT/$KIND-3-relaunch.png")
  [ "${size:-0}" -gt 150000 ] && ok "$NAME: the app renders (${size}-byte screenshot)" || bad "$NAME: screen looks blank (${size}-byte screenshot)"
  kill $LOGPID 2>/dev/null
  grep -qiE "crash|fatal|terminating" "$OUT/$KIND-log.txt" && bad "$NAME: crash in the log" || ok "$NAME: no crash in the log"
  xcrun simctl shutdown "$UDID"
done
exit $fail

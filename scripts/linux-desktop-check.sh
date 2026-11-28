#!/usr/bin/env bash
# Launch a packaged Panda build on a throwaway X11 desktop the way a user would, then poke it
# with real input: the Island (typed timer), the tray menu, and Quit. Screenshots and the app
# log go to $OUT. Used locally and by the release workflow on a clean Ubuntu runner.
#
#   scripts/linux-desktop-check.sh <command that starts Panda> [out-dir]
#   e.g. scripts/linux-desktop-check.sh ~/Downloads/Panda-0.3.1-x86_64.AppImage
#        scripts/linux-desktop-check.sh /opt/Panda/panda            (after installing the .deb)
#
# Needs: Xvfb openbox stalonetray dbus-x11 xdotool imagemagick x11-utils.
# Runs as the current (non-root) user with Chromium's sandbox on, like a normal launch.
set -uo pipefail

APP="$1"
OUT="${2:-$PWD/linux-check}"
DISP=":${DISPLAY_NUM:-77}"
mkdir -p "$OUT"
export DISPLAY="$DISP"
fail=0
step() { echo "== $*"; }
ok() { echo "PASS: $*"; }
bad() { echo "FAIL: $*"; fail=1; }
shot() { import -window root "$OUT/$1.png" 2>/dev/null; }

step "desktop: Xvfb, openbox, session bus, system tray"
Xvfb "$DISP" -screen 0 1600x900x24 >/dev/null 2>&1 &
XVFB=$!
sleep 1
eval "$(dbus-launch --sh-syntax)"
openbox >/dev/null 2>&1 &
sleep 0.5
stalonetray --geometry 4x1-0+0 --icon-size 24 --kludges force_icons_size >/dev/null 2>&1 &
sleep 0.5

# Absolute on-screen geometry (xdotool's position can leave out the window manager's offset).
geom() {
  local info
  info=$(xwininfo -id "$1" 2>/dev/null)
  X=$(echo "$info" | awk '/Absolute upper-left X/ {print $4}')
  Y=$(echo "$info" | awk '/Absolute upper-left Y/ {print $4}')
  WIDTH=$(echo "$info" | awk '/Width:/ {print $2}')
  HEIGHT=$(echo "$info" | awk '/Height:/ {print $2}')
}

# All of Panda's windows are titled "Panda": the Island is the short one docked at the top
# of the screen, the character is the 132-wide one.
find_island() {
  for w in $(xdotool search --onlyvisible --name '^Panda$' 2>/dev/null); do
    geom "$w"
    if [ "$Y" -lt 120 ] && [ "$HEIGHT" -lt 120 ] && [ "$WIDTH" -gt 100 ]; then echo "$w"; return; fi
  done
}
find_buddy() {
  for w in $(xdotool search --onlyvisible --name '^Panda$' 2>/dev/null); do
    geom "$w"
    if [ "$Y" -ge 120 ] && [ "$WIDTH" -gt 60 ] && [ "$WIDTH" -lt 200 ]; then echo "$w"; return; fi
  done
}

step "launch: $APP"
"$APP" >"$OUT/panda.log" 2>&1 &
PANDA=$!
for _ in $(seq 1 40); do
  sleep 0.5
  [ -n "$(find_island)" ] && break
done
sleep 3
if kill -0 "$PANDA" 2>/dev/null; then ok "Panda is running (pid $PANDA)"; else bad "Panda exited at startup"; fi
shot 01-started
xwininfo -root -tree >"$OUT/windows.txt" 2>&1

ISLAND=$(find_island)
BUDDY=""
for _ in $(seq 1 30); do BUDDY=$(find_buddy); [ -n "$BUDDY" ] && break; sleep 0.5; done
[ -n "$ISLAND" ] && ok "Island window exists" || bad "no Island window"
[ -n "$BUDDY" ] && ok "character window exists" || bad "no character window"

step "Island: click the pill, type a timer"
if [ -n "$ISLAND" ]; then
  sleep 8 # first launch: the speech model and every window finish loading
  opened=0
  for _ in 1 2; do
    geom "$ISLAND"
    xdotool mousemove $((X + 40)) $((Y + HEIGHT / 2 + 4)) click 1
    for _ in $(seq 1 10); do
      sleep 0.5
      geom "$ISLAND"
      if [ "$HEIGHT" -gt 150 ]; then opened=1; break 2; fi
    done
  done
  sleep 1
  shot 02-island-open
  [ "$opened" = 1 ] && ok "clicking the pill opens the Island (${WIDTH}x${HEIGHT})" || bad "the Island didn't open"
  FOCUS=$(xdotool getwindowfocus 2>/dev/null)
  [ "$FOCUS" = "$ISLAND" ] && ok "the open Island has the keyboard" || bad "keyboard focus is elsewhere ($FOCUS)"
  xdotool type --delay 40 'set a 1 minute timer'
  sleep 0.5
  shot 03-island-typed
  xdotool key Return
  sleep 7 # confirms, then folds into the countdown pill
  shot 04-countdown
  geom "$ISLAND"
  [ "$HEIGHT" -lt 120 ] && ok "after the typed timer the Island folds back to the pill" || bad "the Island stayed open (${WIDTH}x${HEIGHT})"
fi

step "tray: the menu brings the Island back"
TRAYICON=$(xdotool search --classname 'stalonetray' 2>/dev/null | head -1)
menu_window() {
  for w in $(xwininfo -root -children 2>/dev/null | awk '/^ +0x/ {print $1}'); do
    info=$(xwininfo -id "$w" 2>/dev/null)
    echo "$info" | grep -q 'Map State: IsViewable' || continue
    echo "$info" | grep -q '"Panda"' && continue # Panda's own windows (the popup is "panda")
    mw=$(echo "$info" | awk '/Width:/ {print $2}')
    mh=$(echo "$info" | awk '/Height:/ {print $2}')
    if [ "$mw" -gt 150 ] && [ "$mw" -lt 500 ] && [ "$mh" -gt 200 ] && [ "$mh" -lt 600 ]; then
      MX=$(echo "$info" | awk '/Absolute upper-left X/ {print $4}')
      MY=$(echo "$info" | awk '/Absolute upper-left Y/ {print $4}')
      MH=$mh
      return 0
    fi
  done
  return 1
}
if [ -n "$TRAYICON" ]; then
  geom "$TRAYICON"
  xdotool mousemove $((X + 12)) $((Y + 12)) click 3
  sleep 1.2
  shot 05-tray-menu
  if menu_window; then
    echo "   menu at ${MX},${MY} h=${MH}"
    xdotool mousemove $((MX + 40)) $((MY + 14)); sleep 0.25
    xdotool mousemove $((MX + 46)) $((MY + 15)); sleep 0.35; xdotool click 1 # Open Panda Island
    sleep 2
    geom "$ISLAND"
    [ "$HEIGHT" -gt 150 ] && ok "tray > Open Panda Island opens it" || bad "tray menu didn't open the Island"
    shot 06-tray-reopened
    xdotool key Escape
    sleep 1
  else
    bad "no tray menu appeared"
  fi
else
  bad "no system tray icon"
fi

step "quit from the tray menu"
quit_via_menu() {
  geom "$TRAYICON"
  xdotool mousemove $((X + 12)) $((Y + 12)) click 3
  sleep 1.2
  menu_window || return 1
  sleep 0.6 # let the popup finish appearing before aiming at its last item
  shot "07-quit-menu-$1"
  echo "   menu at ${MX},${MY} h=${MH}; clicking $((MX + 40)),$((MY + MH - 14))"
  # GTK menus act on the item the pointer has entered: move onto it, nudge, then click.
  xdotool mousemove $((MX + 40)) $((MY + MH - 14)); sleep 0.25
  xdotool mousemove $((MX + 46)) $((MY + MH - 13)); sleep 0.35
  shot "08-quit-hover-$1"
  xdotool click 1 # Quit (last item)
}
wait_gone() {
  for _ in $(seq 1 20); do
    sleep 0.5
    kill -0 "$PANDA" 2>/dev/null || return 0
  done
  return 1
}
if [ -n "${TRAYICON:-}" ] && quit_via_menu 1; then ok "chose Quit in the tray menu"; else bad "couldn't find the tray menu"; fi
if wait_gone; then
  ok "Panda quit cleanly"
else
  # A second try tells a missed click on the popup apart from an app that won't quit.
  echo "NOTE: still running 10 s after Quit; opening the tray menu again"
  if quit_via_menu 2 && wait_gone; then
    ok "Panda quit cleanly (second Quit; the first click missed the menu)"
  else
    bad "still running after Quit twice; sending SIGTERM"
    kill "$PANDA"
    sleep 2
  fi
fi
grep -qiE 'segfault|FATAL|Trace/breakpoint|No usable sandbox|SUID sandbox' "$OUT/panda.log" && bad "crash or sandbox error in log" || ok "no crash or sandbox errors in log"

kill "$XVFB" "$DBUS_SESSION_BUS_PID" 2>/dev/null
exit $fail

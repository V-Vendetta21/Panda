# Platform testing record

Bugs reproduced and fixed while preparing the public downloads, and how each package was
checked. "Packaged" means the installed or extracted app from the real artifact, launched the
way a user launches it; runs from the source tree don't count.

## Bugs

| Build | OS / arch | Symptom | Cause | Fix | Verified by |
| --- | --- | --- | --- | --- | --- |
| 0.3.1 AppImage | Ubuntu 24.04, x86-64 | Won't start: `dlopen(): error loading libfuse.so.2` | Ubuntu 24.04 doesn't install libfuse2; AppImages need it | Ship a `.deb` (no FUSE); document `sudo apt install libfuse2t64` for the AppImage | Reproduced on a clean 24.04 install; AppImage runs after installing libfuse2t64 |
| 0.3.1 (all Linux) | X11 with a window manager | Clicking the Island opens it, but typing goes nowhere | The Island window is created non-focusable; on X11 `setFocusable(true)` never updates the window's input hint, so the window manager never gives it the keyboard | On Linux the Island stays focusable and is only ever shown inactive (`src/main/windows.ts`, `src/main/island.ts`) | `scripts/linux-desktop-check.sh`: real clicks and keystrokes under Openbox; typed timer runs |
| 0.3.1 (all Linux) | any | A request to `redirector.gvt1.com` at startup (Chromium spell-check dictionary), contradicting "nothing leaves your computer" | Linux has no OS spell checker, so Chromium downloads Hunspell dictionaries | Spell check off on Linux: `webPreferences.spellcheck`, plus disabling it as each session is created | Chromium net log of a 25 s startup shows no requests |
| 0.3.1 (all Linux) | Wayland session | Panda's windows are native Wayland surfaces: no top-centre Island, no always-on-top, no perching | Electron 45 picks Wayland automatically; Wayland doesn't let apps place their windows | Relaunch once with `--ozone-platform=x11` when XWayland is available (`src/main/index.ts`) | Headless Weston + XWayland: windows appear as X11 windows after the relaunch |
| 0.3.2 pre-release (all platforms; seen on Linux) | Ubuntu 22.04/24.04 | About 1 in 6: Quit from the tray menu does nothing; Panda keeps running | Main-process timers kept running during quit; the character's 200 ms glance check called `isVisible()` on a window that had just been destroyed, threw, and Electron's uncaught-exception dialog held the process open | Stop every timer before any window closes (`stopTimers()` in `src/main/index.ts`), guard the window timers, and force-exit 3 s after Quit as a safety net | Reproduced with real clicks: Quit highlighted and clicked, `before-quit` fired, `will-quit` never did; after the fix 15/15 dev runs and 6/6 installed-.deb runs quit cleanly |
| 0.3.0 mac zips (built on Linux) | macOS, arm64 and x64 | Downloaded copy reported as damaged; can't be opened without removing the quarantine flag | Built on Linux: no codesign, so the bundle seal was broken by the Info.plist and renamed helpers | Build on a Mac (release workflow, `macos-15` and `macos-15-intel`), sign (Developer ID when configured, ad-hoc otherwise), fuses flipped before signing | `mac-repro` job reproduces the failure on the old zip; `mac` jobs run `scripts/mac-package-check.sh` |
| 0.3.0 mac | macOS, hardened runtime | Push-to-talk would be denied the microphone once signed with the hardened runtime | No `com.apple.security.device.audio-input` entitlement | `build/entitlements.mac.plist` | `mac-package-check.sh` checks the signed entitlements |

## Latest results

[Release run](https://github.com/V-Vendetta21/Panda/actions/runs/46172347623) on commit 6dff367 (with the Quit fix; the same results as [the earlier run](https://github.com/V-Vendetta21/Panda/actions/runs/46164334423)). Each job
installed or extracted the real artifact and ran the checks below:

| Job | Runner | Result |
| --- | --- | --- |
| Windows x64 installer | windows-latest | Pass: install, Start menu, launch, uninstall; user data kept. Installer **not code-signed**. |
| .deb | ubuntu-24.04, AppArmor restriction = 1 | Pass: 10/10 desktop checks, Quit on the first try |
| AppImage | ubuntu-24.04, AppArmor restriction = 1, libfuse2t64 | Pass: 10/10 |
| AppImage | ubuntu-22.04, libfuse2 | Pass: 10/10 |
| macOS arm64 | macos-15 (Apple Silicon) | Pass: arch, `codesign --verify --deep --strict` (ad-hoc), mic entitlement, fuses, resources, Finder-style launch, Quit. Gatekeeper **rejects** a downloaded copy: not Developer ID signed or notarized. |
| macOS x64 | macos-15-intel | Same as arm64 |
| Old Linux-built zip (0.3.0 method) | macos-15 | Fails as expected: "code has no resources but signature indicates they must be present"; no fuses; no mic entitlement |

## Package checks

Automated, on native GitHub runners (`.github/workflows/release.yml`):

- **Windows x64** (`windows-latest`): silent per-user install, Start menu entry, launch, screenshot, silent uninstall, notes and settings in `%APPDATA%\Panda` kept.
- **Linux .deb** (`ubuntu-24.04`, AppArmor restriction on): `apt install ./Panda-…deb`, then `scripts/linux-desktop-check.sh panda` checks launch, opening the Island with a click, keyboard focus, a typed timer folding into the countdown, the tray menu reopening the Island, Quit from the tray, and the log for crash or sandbox errors.
- **Linux AppImage** (`ubuntu-22.04` with libfuse2): same desktop check, from `~/Downloads`.
- **macOS arm64** (`macos-15`) and **x64** (`macos-15-intel`): binary architectures, bundled model and runtime, Info.plist, `codesign --verify --deep --strict`, entitlements, fuses, Gatekeeper's verdict on a quarantined copy, launch through LaunchServices, helper processes, crash reports, Quit Apple Event.

Manual (needs a real display or device): the macOS microphone prompt and push-to-talk, the menu-bar icon on a real Mac, Windows SmartScreen and tray on a real PC, Linux tray on GNOME (needs the AppIndicator extension, which Ubuntu ships), and perching on GNOME/KDE under XWayland.

## Checked and not a bug

- **AppImage under Ubuntu 24.04's AppArmor user-namespace restriction.** I expected Chromium's
  sandbox to fail there. With `kernel.apparmor_restrict_unprivileged_userns = 1` (the runner's
  default and Ubuntu's desktop default), the AppImage launched and passed the full desktop check
  with no sandbox errors (`linux-appimage-2404` job). The only AppImage requirement found is libfuse2.

## Mobile (Android, iPhone and iPad)

The mobile app in `mobile/` is checked by `.github/workflows/mobile.yml` on native runners. It
is in development: nothing is signed for distribution or published to a store yet.

### Bugs found by the mobile checks

| Platform | Symptom | Cause | Fix | Verified by |
| --- | --- | --- | --- | --- |
| Android | The ongoing "Timer running" notification stayed after you came back to Panda; a "Timer done" banner could stay after Panda had shown the completion | `@capacitor/local-notifications` `cancel()` only withdraws scheduled notifications, not ones already showing | Also `removeDeliveredNotificationsById` (`mobile/src/core/notify.ts`) | Emulator check reads the active `NotificationRecord`s from `dumpsys notification` |
| Android | After switching away mid-game, Panda came back on Home and the round was gone | Android stopped Panda's process in the background; game rounds lived only in memory | Paused rounds and the open tab are saved on background and restored, paused with Resume | Emulator check (background, relaunch, force stop); web check reloads after backgrounding |
| iPhone, iPad | Stroking Panda never counted as a pat | WebKit leaves `movementX` at 0 on pointer events | Direction from the pointer's own positions | WebKit layout and interaction check |
| iPhone, iPad | Push-to-talk would have been missing on iOS | `@capacitor-community/speech-recognition` ships no Swift package, so Capacitor 8's iOS build leaves it out | A small native plugin on Apple's Speech framework with the same API (`ios/App/App/PandaSpeech.swift`) | Compiles in the Xcode build; needs a real device to check listening |
| Touch screens | Games said "click it or press 1, 2 or 3" | Desktop copy | Touch-only screens say "tap it" and leave out key hints | Web check screenshots |

### Latest results

| Check | Where | Result |
| --- | --- | --- |
| Web bundle, Chromium + WebKit | ubuntu-24.04: 320 px Android, Pixel 7, iPhone 15, iPad Pro 11 portrait/landscape, 375 px Split View | Pass, 31 checks per run: layout, tab targets ≥ 44 pt, Island morph and countdown ring, touch reactions, shared draft, relaunch, voice-unavailable message, game pause and restore, Reduced Motion |
| Android Gradle debug + release | ubuntu-24.04, JDK 21, SDK 36 | Pass: debug APK, release APK and AAB (unsigned: no release key configured) |
| Android emulator (Android 14, Pixel 6 profile) | `scripts/android-device-check.mjs` through the real WebView | Pass, 18/18: first launch, typed timer, background notification + alarm, relaunch countdown, notification withdrawn, done-while-away announced once, Resume after background and after a force stop, microphone denied, typing without the mic, offline game, memory kept |
| Xcode simulator build | macos-15, Xcode 16.4 | Pass (no signing) |
| iPhone 16 Pro and iPad Pro 11-inch simulators | `scripts/ios-sim-check.sh` | Install, launch, background, relaunch and render pass, with no crash in the log. Safe area and iPad side rail confirmed in screenshots |

Not verified yet (needs real devices, signing or store access): speech recognition with a
real microphone, notifications on a locked iPhone, an Android floating Panda overlay (not
built), an iOS Live Activity (not built), and any Play Store or TestFlight distribution.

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

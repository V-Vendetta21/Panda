# Panda for Android, iPhone and iPad

A Capacitor app (React + TypeScript) that runs Panda's own desktop UI components (the
Island, chat, timer, the three games, the Notebook) on a phone or tablet. They talk to
`window.panda` exactly as on the desktop. Here that API is `src/bridge.ts`, backed by an
on-device companion (`src/core/companion.ts`) built on the shared logic in `../src/shared`.

| Layer | File |
| --- | --- |
| Companion (timers, intents, memory, notes, voice states) | `src/core/companion.ts` |
| Storage (Preferences, on the device) | `src/core/storage.ts` |
| Notifications (timer done, Android running timer, tap → timer) | `src/core/notify.ts` |
| Voice (Android SpeechRecognizer, iOS Speech framework) | `src/core/voice.ts`, `ios/App/App/PandaSpeech.swift` |
| Lifecycle (background/foreground, Android Back) | `src/core/lifecycle.ts` |
| App shell, Home, Settings | `src/App.tsx`, `src/ui/` |

Versions: Android 7.0+ (API 24, targets 36). iOS and iPadOS 15+.

## Build

```bash
cd mobile && npm ci
```

```bash
npm run dev            # the app in a browser (voice shows as unavailable there)
```

```bash
npm run android:debug  # web build + cap sync + Gradle → android/app/build/outputs/apk/debug/app-debug.apk
```

```bash
npm run android:release  # AAB + APK; signed when PANDA_KEYSTORE, PANDA_KEYSTORE_PASSWORD, PANDA_KEY_ALIAS, PANDA_KEY_PASSWORD are set
```

```bash
npm run ios:sim        # macOS + Xcode: simulator build in ios/build (no signing)
```

Open the native projects with `npx cap open android` or `npx cap open ios`. Device and
TestFlight builds need your Apple Developer team selected under Signing & Capabilities.

`npm run sounds` regenerates the AAC copies of the game sounds (iOS WebKit can't play Ogg).
`scripts/make-icons.sh` regenerates the app icons from `../build/icon.png`.

## Checks

- `scripts/mobile-web-check.mjs`: layouts and interactions at a narrow Android phone, a
  Pixel, an iPhone, an iPad (portrait, landscape, Split View width) in Chromium and
  WebKit, plus Reduced Motion.
- `scripts/android-device-check.mjs`: drives the installed debug build on an emulator or
  USB device through its real WebView. It covers first launch, a typed timer, the
  background notification and alarm, relaunch, a timer finishing while away (announced
  once), game pause/Resume, the microphone denied, offline play, and memory surviving a
  force stop.
- `scripts/ios-sim-check.sh`: installs and launches the simulator build on an iPhone and
  an iPad simulator, backgrounds and relaunches it, and takes screenshots.

`.github/workflows/mobile.yml` runs all three on native runners.

## Status

| | Android | iPhone & iPad |
| --- | --- | --- |
| Core app (Island, chat, timers, games, Notebook, Settings) | Done; emulator-checked | Done; simulator-launched |
| Timer notification + tap back to the timer | Done; emulator-checked | Done; needs a device check |
| Push-to-talk | Done; denied path checked; needs a device check with a microphone | Done (native Speech plugin); needs a device check |
| Floating Panda over other apps (opt-in overlay) | Not built: needs real-device and Play policy checks first | n/a |
| Timer Live Activity / Dynamic Island | n/a | Not built: needs a widget extension, an Apple team and device checks |
| Store / beta distribution | No Play listing or signing key yet | No App Store / TestFlight access yet |

The website's Mobile section reads `mobile` in `site/src/data/release-manifest.json`. Add a
link there (with `"verified": true`) only after it has been opened from a signed-out
session and installs. Until then the cards say "In development".

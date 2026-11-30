# Panda

A desktop companion for Windows. Your Stickified panda lives on the desktop and perches on real
app windows; **Panda Island** sits at the top centre of the screen with chat, push-to-talk, the
timer, shortcuts and three small games. Both are the same Panda: one conversation, one draft, one timer, one set of
actions.

![Panda perched on a window edge, and its speech bubble](docs/images/perched-and-bubble.png)

![Panda Island: idle pill, listening with live levels, then collapsed into a countdown](docs/images/island.png)

## Try this first

1. Drag Panda onto your editor's title bar area and let go. It lands on the window's top edge with
   its feet over the side, and follows the window when you move or resize it.
2. Press **Ctrl+Alt+Space** and hold it. Say "set a twenty minute timer". Let go.
3. The island shows *Listening* (with real microphone levels), then *Timer set for 20 minutes*,
   then folds itself into a small **19:59** countdown pill.
4. Later, click Panda. The bubble beside it has the same conversation and the running timer.
5. Click the Games button beside the island pill and play a round of Bamboo Bluff.

Other things to say or type: "remember that the demo is on Friday", "what do you remember",
"note: check the retry logic", "open VS Code" (after adding it in Settings → Quick actions),
"pause the timer", "rock paper scissors". Stroke the top of Panda's head with the pointer to pat it.

## Commands (Windows, PowerShell)

You need [Node.js 22.18+](https://nodejs.org/) and Git.

```powershell
git clone https://github.com/v-vendetta21/panda.git
cd panda
npm ci
```

Run in development (the first run downloads the ~42 MB speech model into `resources/`):

```powershell
npm run dev
```

Typecheck, unit tests and a production build:

```powershell
npm run check
```

Build the Windows installer (`dist\Panda-Setup-<version>.exe`):

```powershell
npm run dist:win
```

On Linux or macOS, build the same per-user installer without Wine (needs NSIS: `apt install nsis`):

```bash
npm run dist:win:nsis
```

The installer is per-user and needs no admin rights. It isn't code-signed yet, so SmartScreen will
say "Windows protected your PC": choose **More info → Run anyway**. You can also run the **Build**
workflow in the repository's Actions tab, which uploads the installer as an artifact.

End-to-end check of the real app (Linux, under a virtual display):

```bash
npm i --no-save playwright@1.63.0
npm run build
xvfb-run -a -s "-screen 0 1440x900x24" npm run test:e2e
```

## Packaging on each OS

Each platform is built and checked on its own OS. The **Release** workflow
(`.github/workflows/release.yml`) does all of this on GitHub's runners; the commands below are the
same steps by hand.

**Windows** (PowerShell, NSIS 3 installed):

```powershell
npm run build
npx electron-builder --win dir --x64
node scripts/make-installer.mjs
pwsh scripts/windows-install-check.ps1 -Installer (Get-ChildItem dist\Panda-Setup-*.exe).FullName
```

**macOS** (on a Mac; once per architecture). With a Developer ID certificate and notarization key
in the environment (`CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY`, `APPLE_API_KEY_ID`,
`APPLE_API_ISSUER`) the build is signed and notarized:

```bash
npm run build
npx electron-builder --mac zip --arm64
bash scripts/mac-package-check.sh dist/Panda-*-mac-arm64.zip arm64
```

Without those credentials, add `-c.mac.identity=- -c.mac.notarize=false` for an ad-hoc signed
test build. It runs, but Gatekeeper rejects it after a download, so it isn't published.
(`npm run dist:mac:from-linux` reproduces the old Linux-built zip and is not for distribution.)

**Linux** (Ubuntu or Debian):

```bash
npm run dist:linux
sudo apt install ./dist/Panda-*-linux-amd64.deb
bash scripts/linux-desktop-check.sh panda
```

The desktop check needs `xvfb openbox stalonetray dbus-x11 xdotool imagemagick x11-utils`. It
launches the installed app as your user and drives it with real clicks and keystrokes.

## Publishing a release

1. Bump `version` in `package.json` and write `docs/release-notes/v<version>.md`.
2. Push the commit, then push a tag:

   ```bash
   git tag v0.3.2
   ```

   ```bash
   git push origin v0.3.2
   ```

3. The Release workflow packages every platform on native runners and runs the packaged checks. It
   then publishes a GitHub Release with the Windows installer, the Linux `.deb` and AppImage,
   `SHA256SUMS.txt` and `release-manifest.json`. macOS zips are added only when they're signed with
   a Developer ID and notarized; until then they stay as workflow artifacts and the site shows
   macOS as "in testing".
4. Rebuild the site (`cd site && npm run build`, or run the Site workflow): it reads the new
   manifest, so the download buttons follow the release.

See [docs/platform-testing.md](docs/platform-testing.md) for what each check covers and the bugs
found on the way.

## The download site

The download site lives in [`site/`](site/README.md), in React and TypeScript with Vite:

```bash
cd site && npm ci && npm run dev
```

## Mobile (Android, iPhone and iPad)

Panda for phones and tablets lives in [`mobile/`](mobile/README.md), a Capacitor app that reuses
the desktop's Island, chat, games and Notebook components. It's in development: it builds with
Gradle and Xcode and is checked on the Android emulator and the iOS simulators
(`.github/workflows/mobile.yml`). It isn't on any store yet.

```bash
cd mobile && npm ci && npm run android:debug
```

## macOS notes

On macOS Panda has no Dock icon; it lives in the menu bar. The talk shortcut is ⌃⌥Space. Keys go in
the Keychain, and Panda asks for microphone access on the first press. **Perching on other apps'
windows isn't available on macOS yet** (it needs the Accessibility API), so Panda stays on the
desktop.

## Linux notes

The `.deb` is the easiest on Ubuntu and Debian (no FUSE, a menu entry, an AppArmor profile). The
AppImage runs anywhere with `libfuse2` (`libfuse2t64` on Ubuntu 24.04, which doesn't install it).
Under Wayland, Panda restarts itself through XWayland so it can place the Island and perch; it can
only perch on apps that also run through XWayland. The tray needs AppIndicator support.

## Shortcuts

| Keys | Does |
| --- | --- |
| Ctrl+Shift+Space | Open or close Panda Island (the bubble if the island is off) |
| Ctrl+Alt+Space (hold) | Talk: hold while you speak, release to send. A quick tap records until the next press. |
| Enter / Shift+Enter | Send / new line in the composer |
| Esc | Cancel a recording, close a menu, or put the island/bubble away and return to your app |
| Tab / Shift+Tab | Move through every control |

Both global shortcuts can be changed in Settings. If another app owns one, Panda says so in
Settings, in a notification and in the tray menu; the tray always works.

## How it works

### The character

- **Art.** The head is your drawing (`assets/source/Chibi Panda Smirk Sticker.png`, kept as
  supplied), cleaned by `scripts/build_assets.py`: paper fringe removed, cream face fully opaque,
  pupils split onto their own layer for blinking and glancing. The small chibi body (rounded paws,
  dangling legs) is original SVG in the same marker style. App, tray and installer icons come from
  the same face.
- **Poses:** idle, curious, picked up, falling, landing, perched, sleeping (after 10 idle minutes),
  listening, thinking, talking, happy. Voice poses are derived from the real recording, request and
  speech state in the main process, so they can't drift. A drag interrupts anything ambient.
- **Picking up and perching.** A click opens the bubble; moving more than 5 px picks Panda up. On
  release, Panda falls (gravity, ~¼ s for a short drop) to the first window edge beneath it that
  has room, or to the bottom of the work area. While perched it follows the window, at 30 checks a
  second while the window is moving and 4 a second once it's still; it only ever queries that one
  window. Once a second it checks whether another window now covers its spot. It hops off when the
  window closes, minimizes, maximizes, moves off-screen or gets covered.
- **Window geometry bridge** (`src/main/geometry/`): Win32 through [koffi](https://koffi.dev)
  (prebuilt, no compiler needed): `EnumWindows` in z-order, DWM extended frame bounds, cloaked and
  tool-window filtering, and `screenToDipRect` so mixed-DPI monitors share one unit. X11 through
  Xlib for Linux. Elsewhere Panda just lands on the desktop.
- **Respecting the desktop.** The character window is 132×172 DIPs (at medium size) and never
  focusable. Only opaque panda pixels catch the mouse; everything else clicks through to the app
  below. There are settings for click-through (ignore the mouse entirely), size, hiding,
  hiding in full-screen apps, and glancing.

### Panda Island

- A transparent overlay, centred at the top of the chosen display's work area, above ordinary
  windows. The native window is resized to exactly what's drawn (pill or panel plus a small shadow
  margin), so the title bars and menus around it stay clickable. It is non-focusable while idle,
  and becomes focusable only when you open it on purpose. Closing it hands focus back to the app
  you were in.
- **States:** idle pill (Panda stamp; an active timer takes the text slot), expanded (chat preview,
  text field, Hold to talk, your tiles), listening (mic indicator, live level bars, Send/Cancel;
  shown only once audio is really flowing), thinking/speaking (status, preview, Stop), and feedback
  (*Timer started*, *Microphone unavailable*). Finished actions collapse after the configured
  delay. Errors stay until dismissed or retried.
- **What wins when things overlap:** a voice session, then an unresolved error, then the timer,
  then routine feedback. Because the pill is derived from state, the timer reappears when a voice
  session ends.
- **Settings → Island** has a live preview with labelled sample data (idle / listening / timer).
  The preview never touches the microphone, timers or chat. You can set visibility (always, during
  activity, off), placement (primary display, follow the pointer's display, or a chosen display,
  falling back to a visible one when it's unplugged) and the top offset. Appearance covers
  compact/comfortable size, cream/charcoal surface, accent colour and background opacity (text and
  indicators stay opaque). Contents is the tile order and on/off, with drag handles and keyboard
  buttons. Behavior covers the shortcut, the auto-collapse delay and full-screen suppression.
  Motion offers Match system, Full, Subtle and Reduced. There's also **Reset island to defaults**.
  Everything applies live and persists.

### Surprises and naps

Right-click Panda → **Surprise me** (under *Chat beside Panda*; also in the tray and Settings →
Panda). Panda does one of five things, never the same twice in a row:

1. **Backflip:** crouch, spring, a full tucked flip with a motion trail, a stuck landing, *Ta-da!*
2. **Bamboo snack:** hops down if perched, walks to the right edge of the screen, a stalk shoots
   up, three tugs, *pop*, then it sits and eats it in four bites (crumbs, puffed cheeks) and rubs its belly.
3. **Rocket ride:** a rocket rises around it, goggles on, 3-2-1, lift-off, a looping flight around
   the screen (it banks along its path), the engine sputters, a nosedive, the rocket goes poof, and
   Panda floats down on a bamboo-leaf parachute, dizzy.
4. **Panda roll:** curls into a ball, rolls to the far edge, *bonk*, bounces back, swirly eyes, shakes it off.
5. **Bamboo juggling:** a spotlight, three shoots juggled, one tossed sky-high that lands on its
   head, a wobbly balance, and a bow.

A click mid-surprise makes Panda giggle (it carries on); dragging it stops the surprise; the menu
offers *Stop the surprise*. Moves happen in main along a shared timeline (`src/shared/stunts.ts`)
that the character window reads too, so the window and the animation stay in step. Sounds reuse the
bundled cues and follow game sound and quiet mode. With Reduced motion each phase is a still pose.

**Naps.** After a while with no interaction (Settings → Panda → *Fall asleep after*: 2, 5
(default), 10 or 30 minutes, or Never) Panda yawns, stretches, nods off and sleeps: slow breathing,
a snot bubble, rising Zs, the odd leg twitch, a mumble if you hover. A pat gets a sleepy smile
without waking it. A **click wakes it dramatically**: the bubble pops, eyes snap wide, *!*, it jumps
out of its skin, lands, shakes its head and looks around sheepishly. Waking any other way (the
island, a timer) is a gentle stretch.

### Games and sound

The open island has **Chat** and **Games** tabs. A Games button beside the pill opens straight
to them. Games is a tile under Settings → Island → Contents: it's on by default, and you can move
it or turn it off. Each round lasts 20 to 60 seconds, and every game works with the mouse or keys.

![Bamboo Bluff in the island: two hints, a wrong pick crossed out, the bamboo revealed](docs/images/bamboo-bluff.png)

- **Bamboo Bluff:** three paper tiles hide one bamboo shoot. Panda gives two hints. The first
  leaves at least two tiles possible; both together point to one tile. Every round is generated and
  checked for that. A wrong pick shows which hint ruled the tile out. Three rounds. Keys: 1–3 to
  pick, H for the second hint.
- **Pawprint Pattern** (cooperative memory): Panda taps stamps, you repeat the trail and add one,
  then Panda replays the trail and adds one. Three exchanges win. Each stamp has a shape, a
  label, a key (1–4) and its own pitch. A break shows the trail and where it broke, with *Replay
  the trail*. There's a *Slower playback* option.
- **Ink Catch** (cooperative timing): brush drops are yours and paw drops are Panda's. Catch yours
  in the catch zone with a click or 1–3; Panda catches its own. It starts with a practice drop.
  *Untimed* (and Reduced motion) lets each drop wait for you, with the same lanes and scoring.

A small animated Panda portrait reacts: half-lidded watching, a side-eye on a miss, a nod on a win,
and a smirk when it's ahead. Leaving the Games tab, collapsing or hiding the island **pauses** the
round; coming back offers **Resume**. Every game has Back to games, Restart and Quit game. Chat,
push-to-talk and timers keep working. A timer that finishes mid-game shows a compact toast and
doesn't take focus or the board. Game state lives outside the animation layer, so motion settings
never change gameplay.

**Sound.** Eight cues were generated once with ElevenLabs (sound effects v3), one candidate each,
with **8 generations and 0 retries**. They were trimmed, faded, peak-balanced and bundled as Ogg
files in `src/renderer/src/assets/sounds/`; the masters are in `assets/sounds/raw/` and
`scripts/process_sounds.py` rebuilds them. The cues are paper-open, bamboo-tap, tile-flip,
stamp (four pitch variants made locally), ink-catch, miss, clear and panda-nod. The
generated panda-nod had a single tick, so the second tick was mixed in locally rather than spending
a retry. Sounds play only from the bundled files, on real game events, never on hover, and never
stacked more than three at once. They follow game sound on/off (*Games & sound* settings or the
speaker button in a game), volume and quiet mode, and stop when the island hides. Every sound
has a visual counterpart.

**Symbols.** Emoji were replaced by Panda's own marker-style SVG symbols
(`src/renderer/src/symbols/Symbol.tsx`), each with a text label or accessible name. The emoji
sweep is in the E2E run.

### Appearance

Settings → **Appearance** → *Scrollbar style*: **Paper** (default), **System** or **Bamboo** (a
slim charcoal track and a rounded bamboo-green thumb with one node mark, which gets stronger on
hover or drag). One shared stylesheet (`styles/scrollbar.css`) applies it to the island, bubble,
Settings and Notebook, only where content overflows. The gutter is reserved so nothing shifts.
Changing style is CSS-only, so scroll position, focus, drafts and game state stay put. High contrast
and forced colors always get the system scrollbar, and the style is static, with no motion.

### Chat, voice, memory, actions

- **One session.** The bubble and the island show the same messages, the same in-flight request
  and the same draft. Only one composer is active at a time; the other offers *Continue here*.
- **Actions** (timers, memory, notes, apps, the game, settings) all go through one validated
  dispatcher, whether they come from typing, voice, a tile or Settings.
- **Timers** count down from an end time, so sleep and restarts can't make them drift. Pause,
  resume and cancel are supported. Completion fires once (the flag is saved before announcing), even
  across a restart.
- **Voice:** push-to-talk only from an explicit press. Speech-to-text runs **on this computer**:
  Whisper tiny.en, 8-bit ONNX, run in a WebAssembly worker, about 2 s for a short sentence on a
  laptop. Audio never leaves the machine and no account is needed. Spoken replies use Windows' own
  voices; mute and Stop are one click. If the microphone or model isn't available, the text flow
  keeps working and the island says why.
- **Chat providers.** **Local only** (default) handles commands and small talk with no network
  at all. For other questions you can pick **Claude** (Anthropic's SDK, `claude-opus-5-5` by
  default), **OpenAI**, **Groq**, or **Custom**: any OpenAI-compatible server, such as
  OpenRouter, Together, Mistral, LM Studio or Ollama, at a base URL you enter (HTTPS, or
  `http://localhost`). Each provider has its own API key, model field (filled from the server's
  model list after *Test connection*) and connection test. Switching providers never deletes a
  key. Replies stream and can be cancelled or retried. Panda sends only this conversation, plus your
  memory if you tick *share memory*. Keys are stored with Windows DPAPI (Electron
  `safeStorage`) and never reach a renderer. If the chosen provider has no key, Panda stays local.
  The island and bubble show which provider is answering.
- **Memory** saves only when you ask ("remember that …"). It refuses passwords and card numbers.
  You can view, edit and forget entries in Settings → Memory. Chat history is cleared separately.
- **App shortcuts** come from a list you configure, and launch only after you confirm.
- **Notebook.** Projects, notes and next steps from the earlier Panda are migrated on first run.
  The original file is kept as `panda-data.v1-backup.json`, and migration is safe to repeat. They
  live under **Notebook** in Settings and the tray. Fresh installs open straight into the companion.

### Security

Every renderer is sandboxed and context-isolated behind a fixed preload API, with a strict CSP.
Only the hidden voice window may use WebAssembly and the microphone. Every IPC message is checked
for its sender window and validated in main. Links open only in the system browser, on your click.
The packaged binary has Electron fuses set (no run-as-Node, no inspector, asar integrity).

## Reused components and where they're mounted

Both libraries are vendored under `src/renderer/src/vendor/` with their sources and licences.
Layerwake's `--mg-*` properties are mapped to Panda's tokens in `styles/tokens.css`. Each element
has one layout-animation owner: Motion Primitives for the island shell, Layerwake inside it. Timing
and easing tokens are shared (`lib/motion.ts`, `--pd-*` CSS variables).

| Source | Component | Mounted in |
| --- | --- | --- |
| Layerwake | WaveformEqualizer | Island and bubble listening state, driven by real, smoothed mic levels; the pill's mini meter; the Settings preview (simulated, labelled "Sample levels") |
| Layerwake | ProgressRing | Island timer tile, the countdown pill, the bubble timer (time shown beside it) |
| Layerwake | ChatTypingRelay | Island chat tile and bubble conversation (real messages, a real waiting cue, Retry on errors) |
| Layerwake | ToastStack | Island panel and bubble: saved memories, timer done, recoverable errors with Retry |
| Layerwake | DragReorderList | Settings → Island → Contents (tile order, with keyboard buttons) |
| Layerwake | circle-reveal (`revealCircle`) | Settings → Island preview, cream/charcoal switch (instant in Reduced) |
| Motion Primitives | MorphingPopover | The island shell: pill ↔ panel morph around the top-centre anchor (also the layout morph when entering and leaving Games); dismissal and focus adapted to a native overlay |
| Motion Primitives | AnimatedBackground | Settings tab list and the island's Chat/Games tab highlight (keyboard selection is independent of the animation) |
| Motion Primitives | AnimatedGroup | Staged entrance of the island's quick-action tiles and the game cards |
| Motion Primitives | SlidingNumber | Countdown digits in the island and bubble; static text in Reduced |

Reduced motion keeps every state and control, with no movement. Continuous effects stop when their
surface is hidden.

## Verification

Run in a Linux container (Xvfb), not on Windows:

- `npm run check`: typecheck, **64 unit tests** (game rules: Bluff uniqueness over 500 seeds, Pawprint turns, Ink Catch pacing and untimed equivalence; migration and its repeatability, settings
  validation, intents including Whisper-style phrasings, timers without drift, memory, island
  status priority, ledge and landing geometry, multi-monitor perches, IPC validation), production
  build.
- `npm run test:e2e`: **191 checks on the real app**, covering all four of the brief's steps. Real
  xterm windows serve as perches, and xdotool provides real drags and hotkeys. A spoken WAV goes
  through Chromium's fake microphone, so recording, levels and on-device Whisper are exercised
  for real. A local stand-in plays Claude to test streaming, service errors, retry and cancel.
  Highlights:
  - Panda perches on an editor window and follows it through a move and a resize.
  - It hops off when the window is covered, closed or minimized.
  - Click-through and focus behave as intended, and the tray restores Panda three times in a row.
  - The island stays centred and tight around the pill, and the shortcut focuses the composer.
  - Esc, rapid open/close, full-screen suppression, a missing display, and live settings all work.
  - Saying "set a twenty minute timer" starts a 20:00 timer, and the island collapses into the
    countdown.
  - The draft and timer carry between the bubble and the island.
  - Memory editing works, and chat, memory, settings and the timer's end time survive a restart.
  - v1 data migrates into the Notebook, and repeating the migration changes nothing.
  - Both libraries are mounted where listed above, and Reduced motion stops all animation.
  - All three games launch from the compact button and the tab, and complete and replay. Pause on
    tab change and on collapse, then resume, by mouse and keyboard. A timer finishes mid-game
    without taking the board. On a 600 px work area the board fits. Every cue loads from a bundled
    .ogg, and muting persists across a restart. There's no emoji in the island or Settings.
  - A custom OpenAI-compatible stand-in streams a reply with that provider's own key and model.
    Keys are kept per provider, and Panda stays local without a key.
  - The scrollbar style applies live to every page, keeps the scroll position and survives a
    restart.
- The packaged app (`electron-builder --dir`) was launched. It loaded koffi from the unpacked asar
  and the model from resources, and transcribed the spoken timer request.
- All 16 Win32 function prototypes were checked with koffi's parser. They have **not** been run on
  Windows.

### Still needs a Windows run

1. **Perching on real Windows apps:** DWM bounds, cloaked windows, UWP apps, maximized and snapped
   windows, and following a window during a live drag.
2. **Mixed-DPI and multiple monitors:** perching across a 100% and a 150% display, unplugging the
   island's display.
3. **Click-through and focus:** transparent pixels around Panda and the pill pass clicks to the app
   below, the idle island never steals focus, and Esc returns focus to the previous app.
4. **Hold-to-talk with the global shortcut:** release detection when the key is let go. If Windows
   swallows the key-up, a tap-to-toggle fallback still works.
5. **Full-screen detection** (`SHQueryUserNotificationState`), Windows TTS voices, the microphone
   privacy prompt, DPAPI key storage, toast notifications, start at login, and the installer.
6. **Game audio on Windows output devices** (volume balance, no clicks), the Bamboo scrollbar
   with Windows high-contrast themes (it should fall back to the system bar), and real OpenAI and
   Groq keys (only a local stand-in was used here).

### Windows smoke test (about 10 minutes)

1. Install `Panda-Setup-0.3.1.exe`. Panda sits bottom-right; a small *Panda* pill sits top-centre.
2. Open Notepad or VS Code, not maximized. Drag Panda onto its top edge; it sits with its legs
   over the side. Move and resize the window: Panda follows. Minimize it: Panda drops to the
   taskbar.
3. Click the empty space beside Panda's ears and beside the pill: the app underneath gets the click.
4. In Notepad, press **Ctrl+Shift+Space**, type "set a 1 minute timer", press Enter. The island
   collapses into a countdown; typing in Notepad works again without clicking. At 0:00 you get a
   chime and *Timer done*.
5. Hold **Ctrl+Alt+Space**, say "set a twenty minute timer", let go. Check that *Listening* bars
   move with your voice. (Allow microphone access if Windows asks.)
6. Click Panda: the bubble shows the same chat and timer. Type half a sentence, press Esc, open the
   island: the draft is there.
7. Settings → Island: switch to Charcoal and Comfortable, move the tiles, set *Show during
   activity*. Each change applies immediately. Quit from the tray and start Panda again: it's all
   kept, including the timer.
8. Tray → Hide buddy / Show buddy; Click-through on and off.
9. If you used the earlier Panda: Settings → Notebook shows your projects and next steps.
10. Click the Games button beside the pill. Play each game once with the mouse and once with
    keys. Set a 1-minute timer first: when it finishes mid-game, the board stays put. Click
    into another app: the round pauses, and the island offers Resume.
11. Settings → Games & sound: change the volume, mute, and confirm. Settings → Appearance → Bamboo:
    scroll the island chat and Settings. Turn on a Windows contrast theme: scrollbars go native.
12. Settings → Voice & chat: pick OpenAI or Groq, paste a key, Test connection, choose a model
    from the list, and ask Panda a question.

## References

See [docs/reference-notes.md](docs/reference-notes.md). Capri (PolyForm Noncommercial) was studied
for how desktop perching *behaves*; none of its code, art or text is used. HeyClicky informed quick
voice invocation and compact listening feedback.

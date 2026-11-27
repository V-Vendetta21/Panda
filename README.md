# Panda

A desktop companion for Windows. Your Stickified panda lives on the desktop and perches on real
app windows; **Panda Island** sits at the top centre of the screen with chat, push-to-talk, the
timer and shortcuts. Both are the same Panda: one conversation, one draft, one timer, one set of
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

Build the Windows installer (`dist\Panda-Setup-0.2.0.exe`):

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
- **Chat modes.** **Local** (default) handles commands and small talk with no network at all.
  **Local + Claude** sends other questions to Anthropic's API (`claude-opus-5-5`, streaming,
  cancellable, retryable, with a connection test). It sends only this conversation, plus your
  memory if you tick *share memory*. The key is stored with Windows DPAPI (Electron
  `safeStorage`), never in a renderer.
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
| Motion Primitives | MorphingPopover | The island shell: pill ↔ panel morph around the top-centre anchor; dismissal and focus adapted to a native overlay |
| Motion Primitives | AnimatedBackground | Settings tab list (keyboard selection is independent of the animation) |
| Motion Primitives | AnimatedGroup | Staged entrance of the island's quick-action tiles |
| Motion Primitives | SlidingNumber | Countdown digits in the island and bubble; static text in Reduced |

Reduced motion keeps every state and control, with no movement. Continuous effects stop when their
surface is hidden.

## Verification

Run in a Linux container (Xvfb), not on Windows:

- `npm run check`: typecheck, **57 unit tests** (migration and its repeatability, settings
  validation, intents including Whisper-style phrasings, timers without drift, memory, island
  status priority, ledge and landing geometry, multi-monitor perches, IPC validation), production
  build.
- `npm run test:e2e`: **103 checks on the real app**, covering all four of the brief's steps. Real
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

### Windows smoke test (about 10 minutes)

1. Install `Panda-Setup-0.2.0.exe`. Panda sits bottom-right; a small *Panda* pill sits top-centre.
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

## References

See [docs/reference-notes.md](docs/reference-notes.md). Capri (PolyForm Noncommercial) was studied
for how desktop perching *behaves*; none of its code, art or text is used. HeyClicky informed quick
voice invocation and compact listening feedback.

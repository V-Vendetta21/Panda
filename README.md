# Panda

A small desktop buddy for picking up where you left off. Panda sits at the edge of your screen.
Mid-task, you hand it a thought in a couple of seconds; when you come back to a project, it tells
you where you left off.

![Panda's panel: Back to it, All notes, Settings, and the shortcut-taken banner](docs/images/panel-views.png)

![The buddy on the desktop: idle, mid-blink, perked up](docs/images/buddy-poses.png)

- **Summon:** click the panda, press **Ctrl+Shift+Space**, or use the tray icon.
- **Drop a thought:** the caret is already in the box. Type, paste a link, or paste code.
  **Ctrl+Enter** saves; **Esc** puts the panel away and keeps your draft.
- **Leave a next step:** one per project. Set it from the box (**Set next step**,
  or **Ctrl+Shift+Enter**), or promote any note with **Make next step**. It stays until you press
  **Done** or replace it.
- **Back to it:** each project opens on its next step and its three most recent notes.
  **All notes** lets you search, edit, copy or delete.

Everything is stored locally in one JSON file. There's no account, and the app needs no network.

## Commands (Windows, PowerShell)

You need [Node.js 22.18 or newer](https://nodejs.org/) (LTS is fine) and Git.

```powershell
git clone https://github.com/v-vendetta21/panda.git
cd panda
npm ci
```

Run it in development (live-reloads the panel and buddy):

```powershell
npm run dev
```

Typecheck, unit tests, and a production build:

```powershell
npm run check
```

Build the Windows installer. It lands in `dist\Panda-Setup-0.1.0.exe`:

```powershell
npm run dist:win
```

The installer is per-user and needs no admin rights. It's unsigned, so SmartScreen will show
"Windows protected your PC" → **More info** → **Run anyway**. To sign it, set `CSC_LINK` and
`CSC_KEY_PASSWORD` before `npm run dist:win`.

You can also get an installer without a local toolchain: run the **Build** workflow from the
repository's Actions tab. Its `windows-installer` job uploads `Panda-Setup-*.exe` as an artifact.

**Building the installer on Linux or macOS (no Wine).** electron-builder's NSIS target needs Wine
off Windows. `npm run dist:win:nsis` avoids that: it packages the Windows app with
electron-builder, then compiles [`build/installer.nsi`](build/installer.nsi) with a native
`makensis` (`apt install nsis` or `brew install makensis`). The result is the same kind of
per-user installer: Start-menu shortcut, Apps & Features entry, "Start Panda now" on the last
page. Its uninstaller removes only the files it installed and keeps your notes.

```bash
npm run dist:win:nsis
```

Optional, end-to-end run of the real app (it launches Panda, so close any running copy first):

```powershell
npm i --no-save playwright@1.63.0
npm run build
npm run test:e2e
```

## Keyboard

| Where | Key | Does |
| --- | --- | --- |
| Anywhere | Ctrl+Shift+Space | Open Panda / put it away (change in Settings) |
| Note box | Ctrl+Enter | Save note |
| Note box | Ctrl+Shift+Enter | Set as next step |
| Panel | Esc | Close a menu or edit first; otherwise put the panel away |
| Panel | Ctrl+F | All notes, with search |
| Project name | ↓ / ↑ / Enter | Open the project list, move, switch |
| Panel | Tab / Shift+Tab | Move between controls (visible focus ring) |

## Where things are kept

- Data: `%APPDATA%\Panda\panda-data.json`, holding projects, notes, next steps, settings, the
  selected project, the buddy's position and your unsaved draft. **Settings → Show data file**
  opens it in Explorer.
- Writes are atomic (temp file, then rename, retried if antivirus briefly locks the file). If a
  write fails, nothing in the app changes: your text stays in the box with a **Retry** button.
- If the file is ever unreadable, it's renamed to `panda-data.json.corrupt-<time>` and kept.
  Panda starts fresh rather than overwriting it.

## How it's built

Electron 45 + React 19 + TypeScript, bundled by electron-vite.

```
src/main/        main process: windows, tray, global shortcut, IPC, persistence (store.ts)
src/preload/     the bridge: a fixed list of functions on window.panda, nothing else
src/renderer/    two sandboxed pages: buddy.html (the mascot) and panel.html (the panel)
src/shared/      pure logic shared by all three: data model, actions, geometry, shortcut parsing
assets/source/   the supplied drawing, untouched
scripts/         build_assets.py (art pipeline), e2e.mjs (end-to-end check)
test/            unit tests (node --test)
```

- **Two windows.** The **buddy** is a small transparent, always-on-top, *non-focusable* window, so
  clicking it never steals focus from what you're working in. It ignores the mouse except over
  opaque panda pixels (alpha hit-testing with forwarded mouse moves), so the transparent corners
  around the head click through to whatever is underneath. The **panel** is a separate focusable
  window, created hidden at launch so it opens instantly.
- **Placement.** The panel opens beside the buddy on the side facing the middle of the screen,
  bottoms aligned, clamped to that display's work area (never under the taskbar), and shrinks on
  small or high-scaling screens. The buddy's position is saved when you drop it, restored at launch,
  and pulled back onto a visible display when monitors change.
- **Security.** `contextIsolation`, `sandbox`, no `nodeIntegration`, a strict CSP, navigation and
  `window.open` blocked, permissions denied. Every IPC message is checked: it must come from one of
  Panda's own windows, and its shape is validated in main. Notes are only ever rendered as text.
  Links open only when you press their **Open** button, and only `http(s)` links, via the system
  browser. The packaged binary has Electron fuses set: no run-as-Node, no `NODE_OPTIONS`, no
  inspector flags, and only the integrity-checked `app.asar` loads.
- **Mascot.** `scripts/build_assets.py` derives everything from
  `assets/source/Chibi Panda Smirk Sticker.png`. It trims the margin, drops faint fringe outside
  the marker outline, makes the cream face fully opaque, splits the pupils into their own layer for
  blinking (the eye patch underneath is filled from its own shading), and writes the app, tray and
  installer icons. The idle pose is the cleaned original, not a redraw. The script needs Python 3
  with Pillow, and only has to be re-run if the art changes.
- **Motion.** Settle-in at launch, an occasional blink (sometimes a lazy double), a perk when
  called, a tiny nod when something is saved, and a tuck when the panel closes. Each motion lives on
  its own layer and can be interrupted. **Settings → Motion** can follow Windows' "Animation
  effects" setting, reduce motion (no movement at all), or always animate.

## Verification

Everything below was run in a Linux container (Xvfb virtual display), not on Windows.

- `npm run check`: typecheck, 30 unit tests, production build, all passing. The unit tests cover
  the data model, IPC validation, link safety, persistence failure and recovery, and window
  geometry, including taskbar insets, a display with negative coordinates, a 150%-scaled 1366×768
  screen, a narrow screen, and a monitor being unplugged.
- `npm run test:e2e`: 83 checks against the real built app, passing at 1440×900 and at 1024×600.
  The global hotkey, clicks on the buddy and drags use real X11 input (xdotool). It covers every
  item in the brief's checklist: two projects; a note and a byte-exact code snippet saved with the
  shortcut; entries staying with their project; one next step each; quit and reopen restoring
  notes, next steps, selected project and buddy position; the draft surviving Esc; keyboard
  navigation; a shortcut already taken by another app, recovered by recording a new one; reduced
  motion; transparent pixels outside the panda; the tray hiding and restoring the buddy; and a
  failed disk write that keeps the draft and recovers with Retry.
- The packaged app (`electron-builder --dir`) was launched and checked: pages load from `app.asar`
  with the CSP, resources are found, and the hotkey works.
- The Windows app (`dist\win-unpacked\Panda.exe`) was built here and inspected: Panda's icon in 9
  sizes, version info, and all six fuses set. The installer `Panda-Setup-0.1.0.exe` was built
  with `npm run dist:win:nsis`, because Wine crashes in this container. It was checked
  statically: 7-Zip extracts a payload byte-identical to the tested app folder plus the
  uninstaller; it requests no admin (`asInvoker`); and the panda artwork is in its pages. It has
  **not been run on Windows**.

### Still needs a Windows test

These depend on Windows itself and can't be exercised on Linux:

1. **Click-through.** The transparent corners around the buddy pass clicks to the window
   underneath. (Linux can't forward mouse moves to a click-through window, so there the whole small
   window is clickable.)
2. **Focus hand-back.** Clicking the buddy leaves focus in your current app, and closing the panel
   (Esc, ×, or the shortcut) returns focus to the app you were in.
3. **Taskbar and multi-monitor.** The panel stays clear of the taskbar on every edge (bottom, left,
   top, auto-hide), across mixed-DPI monitors, and the buddy comes back after you unplug its monitor.
4. **Shell integration.** The real tray icon and its click; the "shortcut is taken" notification;
   *Start Panda when I sign in*; Windows' *Animation effects* off → Panda reduces motion when set
   to *Match my system setting*.
5. **Installer.** Install, Start-menu shortcut, the Apps & Features entry, upgrading over a running
   Panda, uninstall, and data kept across reinstall.

### Windows smoke test (about 5 minutes)

1. Run `Panda-Setup-0.1.0.exe`. When it finishes, the panda settles into the bottom-right corner,
   above the taskbar.
2. Click into Notepad, then click the panda. The panel opens beside it. Press **Esc**: Notepad
   should have focus again, so typing goes into Notepad.
3. Click the empty space just outside the panda's ears: Notepad (or the desktop) should get the click.
4. Press **Ctrl+Shift+Space** from any app. Type `first thought` and press **Ctrl+Enter**. You
   should see "✓ Saved to Inbox" and the panda nods.
5. Project name ▾ → **+ New project** → `Test` → Enter. Paste a few lines of code and press
   **Ctrl+Enter**. Switch back to Inbox: the code is not there. Switch to Test: it is, in monospace,
   with the indentation intact.
6. Type half a sentence, press **Esc**, press **Ctrl+Shift+Space**: the half sentence is still there.
7. Drag the panda to the top-left of the screen and open it: the panel should fit on screen,
   to the panda's right. Drag the panda onto a second monitor if you have one and repeat.
8. Tray icon → **Hide buddy**, then tray → **Show buddy**. Tray → **Quit**, start Panda from the
   Start menu: the notes, the next step, the selected project and the panda's position are all back.
9. Settings → **Change shortcut**, press something like **Ctrl+Alt+P**: it shows *Working*. Then
   try a shortcut another app already owns: Panda says so and keeps the old one.
10. Settings → Motion → **Reduce motion**, save a note: no nod, no blink.

## Scope

This version is built around what you type or paste. Voice and AI aren't included. See
[docs/reference-notes.md](docs/reference-notes.md) for the short HeyClicky study that informed
the summon and dismiss behaviour.

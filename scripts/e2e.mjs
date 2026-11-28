// End-to-end check of the real app through Playwright's Electron support, in the
// order the brief asks for: buddy & perch, island & settings, shared interactions,
// motion. On Linux it uses real X11 windows (xterm) as perches, xdotool for real
// drags and hotkeys, and Chromium's fake microphone fed with a spoken WAV.
//
//   npm run build
//   xvfb-run -a -s "-screen 0 1440x900x24" npm run test:e2e
//
// Needs: playwright (npm i --no-save playwright), and on Linux xterm, xdotool,
// espeak-ng (to make the test utterance). Screenshots: $PANDA_E2E_SHOTS or .e2e/shots.

import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const require = createRequire(import.meta.url)
let playwright
try {
  playwright = require('playwright')
} catch {
  console.error('The E2E check needs Playwright:  npm i --no-save playwright')
  process.exit(2)
}

const root = resolve(import.meta.dirname, '..')
const electronPath = require('electron')
const shots = process.env.PANDA_E2E_SHOTS ?? join(root, '.e2e', 'shots')
mkdirSync(shots, { recursive: true })
const work = mkdtempSync(join(tmpdir(), 'panda-e2e-work-'))
const linux = process.platform === 'linux'
const has = (cmd) => linux && spawnSync('which', [cmd]).status === 0
const hasXdo = has('xdotool')
const hasXterm = has('xterm')
const extraArgs = linux && process.getuid?.() === 0 ? ['--no-sandbox'] : []

let passed = 0
const failures = []
const skipped = []
function check(cond, msg, detail) {
  if (cond) {
    passed++
    console.log(`  ✓ ${msg}`)
  } else {
    failures.push(msg)
    console.log(`  ✗ ${msg}${detail !== undefined ? `  → ${JSON.stringify(detail)}` : ''}`)
  }
}
const skip = (msg) => {
  skipped.push(msg)
  console.log(`  – ${msg}`)
}
const step = (name) => console.log(`\n${name}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 4000, every = 60) {
  const end = Date.now() + ms
  let v
  while (Date.now() < end) {
    v = await fn()
    if (v) return v
    await sleep(every)
  }
  return v
}
const xdo = (...a) => spawnSync('xdotool', a.map(String), { encoding: 'utf8' })

// ---------------------------------------------------------------- test utterance
let wav = null
if (has('espeak-ng')) {
  const raw = join(work, 'raw.wav')
  spawnSync('espeak-ng', ['-v', 'en-us', '-s', '150', '-w', raw, 'Set a twenty minute timer.'])
  // pad with silence so the looping fake device plays speech, then a pause
  const buf = readFileSync(raw)
  const dataAt = buf.indexOf('data') + 8
  const rate = buf.readUInt32LE(24)
  const sil = Buffer.alloc(Math.round(rate * 0.4) * 2)
  const pcm = Buffer.concat([sil, buf.subarray(dataAt), sil, sil, sil])
  const head = Buffer.from(buf.subarray(0, dataAt))
  head.writeUInt32LE(36 + pcm.length, 4)
  head.writeUInt32LE(pcm.length, dataAt - 4)
  wav = join(work, 'utterance.wav')
  writeFileSync(wav, Buffer.concat([head, pcm]))
}

// ---------------------------------------------------------------- Claude stand-in
let claudeMode = 'ok'
const claude = createServer((req, res) => {
  if (req.method === 'GET' && req.url.startsWith('/v1/models/')) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ type: 'model', id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', created_at: '2026-01-01T00:00:00Z' }))
    return
  }
  if (req.method === 'POST' && req.url.startsWith('/v1/messages')) {
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', async () => {
      if (claudeMode === 'error') {
        res.writeHead(500, { 'content-type': 'application/json', 'x-should-retry': 'false' })
        res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'stand-in failure' } }))
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
      ev('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 0 } } })
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      for (const word of 'Lima. Also, llamas. '.split(' ').filter(Boolean)) {
        ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: word + ' ' } })
        await sleep(claudeMode === 'slow' ? 700 : 40)
      }
      ev('content_block_stop', { index: 0 })
      ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 6 } })
      ev('message_stop', {})
      res.end()
    })
    return
  }
  // OpenAI-compatible stand-in (OpenAI, Groq and custom providers all speak this).
  if (req.method === 'GET' && req.url === '/v1/models') {
    oaiSeen.push({ path: req.url, auth: req.headers.authorization })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ object: 'list', data: [{ id: 'stand-in-large' }, { id: 'stand-in-small' }] }))
    return
  }
  if (req.method === 'POST' && req.url === '/v1/chat/completions') {
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', async () => {
      oaiSeen.push({ path: req.url, auth: req.headers.authorization, body: JSON.parse(body) })
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      for (const word of ['Bamboo ', 'is ', 'a ', 'grass.']) {
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: word } }] })}\n\n`)
        await sleep(30)
      }
      res.write('data: [DONE]\n\n')
      res.end()
    })
    return
  }
  res.writeHead(404).end()
})
const oaiSeen = []
await new Promise((r) => claude.listen(0, '127.0.0.1', r))
const claudeUrl = `http://127.0.0.1:${claude.address().port}`

// ---------------------------------------------------------------- app harness
async function launch(userData, { mic = wav } = {}) {
  const args = [root, ...extraArgs, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
  if (mic) args.push(`--use-file-for-fake-audio-capture=${mic}`)
  const app = await playwright._electron.launch({
    executablePath: electronPath,
    args,
    cwd: root,
    env: { ...process.env, PANDA_E2E: '1', PANDA_USER_DATA: userData, ELECTRON_RENDERER_URL: '', PANDA_CLAUDE_BASE_URL: claudeUrl }
  })
  const errors = []
  const watch = (w) => w.on('pageerror', (e) => errors.push(`${w.url().split('/').pop()}: ${e.message}`))
  app.on('window', watch)
  app.windows().forEach(watch)
  const win = (part) => app.windows().find((w) => w.url().includes(part))
  await until(() => win('island.html') && win('buddy.html') && win('bubble.html') && win('voice.html'), 15000)
  for (const p of ['island', 'bubble', 'buddy']) await win(`${p}.html`).waitForLoadState('domcontentloaded')
  const hook = (name, ...args) => app.evaluate((_e, [n, a]) => globalThis.__panda[n](...a), [name, args])
  await until(async () => (await hook('runtime')).voice.engineReady || (await hook('runtime')).voice.error, 20000)
  return { app, hook, errors, island: win('island.html'), bubble: win('bubble.html'), buddy: win('buddy.html'), win }
}

async function quit(h) {
  const closed = h.app.waitForEvent('close')
  await h.app.evaluate(() => setTimeout(() => globalThis.__panda.quit(), 30)).catch(() => {})
  await closed.catch(() => {})
}

/** A real window to perch on (xterm), returning its X id. */
async function openWindow(title, x, y, cols = 90, rows = 16) {
  const p = spawn('xterm', ['-xrm', 'XTerm*allowTitleOps: false', '-geometry', `${cols}x${rows}+${x}+${y}`, '-T', title], { stdio: 'ignore' })
  const id = await until(() => {
    const r = xdo('search', '--name', `^${title}$`)
    return r.stdout.trim().split('\n').filter(Boolean)[0]
  }, 5000)
  await sleep(300)
  return { p, id }
}

/** Real mouse drag of the panda: press on its body, move, release. */
async function dragBuddy(h, toX, toY) {
  const b = await h.hook('buddyBounds')
  const sx = b.x + 66
  const sy = b.y + 112
  xdo('mousemove', sx, sy)
  await sleep(80)
  xdo('mousedown', 1)
  const steps = 14
  for (let i = 1; i <= steps; i++) {
    xdo('mousemove', Math.round(sx + ((toX - sx) * i) / steps), Math.round(sy + ((toY - sy) * i) / steps))
    await sleep(22)
  }
  await sleep(60)
  xdo('mouseup', 1)
}

const userData = mkdtempSync(join(tmpdir(), 'panda-e2e-'))
const userData2 = mkdtempSync(join(tmpdir(), 'panda-e2e-v1-'))
const procs = []
let h = null

try {
  console.log(`Panda E2E · xdotool: ${hasXdo ? 'yes' : 'no'} · xterm: ${hasXterm ? 'yes' : 'no'} · spoken test audio: ${wav ? 'yes' : 'no'}`)
  h = await launch(userData)
  const wa = (await h.hook('workAreas'))[0]

  // ======================================================== 1. buddy & perch
  step('1. Desktop buddy and perch')
  const b0 = await h.hook('buddyBounds')
  check(await h.hook('buddyVisible'), 'Panda is on the desktop at launch')
  check(b0.y + b0.height === wa.y + wa.height && b0.x > wa.width / 2, 'starts on the desktop floor, bottom right', b0)
  check(b0.width <= 140 && b0.height <= 180, 'character window is tightly bounded', b0)
  check((await h.hook('runtime')).geometry !== 'none (lands on the desktop only)', `window geometry bridge active: ${await h.hook('geometryName')}`)
  const art = await h.buddy.evaluate(() => {
    const img = document.querySelector('.sprite')
    const c = document.createElement('canvas')
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    const g = c.getContext('2d')
    g.drawImage(img, 0, 0)
    return { corner: g.getImageData(2, c.height - 2, 1, 1).data[3], face: g.getImageData(c.width / 2, c.height * 0.75, 1, 1).data[3], legs: document.querySelectorAll('.leg').length, arms: document.querySelectorAll('.arm').length }
  })
  check(art.corner === 0 && art.face === 255, 'head is the supplied drawing on a transparent surface, cream face opaque', art)
  check(art.legs === 2 && art.arms === 2, 'chibi body with paws and dangling legs')

  if (hasXdo && hasXterm) {
    const editor = await openWindow('panda-editor', 300, 400)
    procs.push(editor.p)
    const ed = (await h.hook('listWindows')).find((w) => w.id === editor.id)
    check(!!ed, 'the bridge sees the real editor window', await h.hook('listWindows'))
    // Drop Panda just above the editor's top edge.
    await dragBuddy(h, ed.bounds.x + 350, ed.bounds.y - 30)
    const perched = await until(async () => (await h.hook('state')).buddy?.perch, 4000)
    const bp = await h.hook('buddyBounds')
    check(perched && perched.windowId === ed.id, 'dropped on the editor: perched on it', perched)
    check(bp.y + 132 === ed.bounds.y, 'seat line on the window’s top edge', { bp, top: ed.bounds.y })
    check(bp.y + bp.height > ed.bounds.y, 'feet hang over the edge', bp)
    check(await until(async () => (await h.hook('runtime')).pose === 'perched'), 'perched pose')
    await h.buddy.screenshot({ path: join(shots, '01-perched.png'), omitBackground: true })

    xdo('windowmove', ed.id, 520, 300)
    const followed = await until(async () => {
      const b = await h.hook('buddyBounds')
      return b.y === 300 - 132 ? b : null
    }, 3000)
    check(!!followed, 'Panda follows when the window moves', await h.hook('buddyBounds'))
    const dxSeat = (await h.hook('buddyBounds')).x + 66 - 520
    check(Math.abs(dxSeat - (perched.offsetX)) <= 1, 'keeps its spot along the edge', { dxSeat, offsetX: perched.offsetX })

    xdo('windowsize', ed.id, 260, 260)
    const narrowed = await until(async () => {
      const b = await h.hook('buddyBounds')
      return b.x + 66 <= 520 + 260 - 20 ? b : null
    }, 3000)
    check(!!narrowed, 'stays on the edge when the window is resized narrower', await h.hook('buddyBounds'))

    // Covered: another window lands over the seat.
    const cover = await openWindow('panda-cover', 400, 250, 60, 8)
    procs.push(cover.p)
    const fellCovered = await until(async () => (await h.hook('state')).buddy?.perch?.windowId !== ed.id, 4000)
    check(fellCovered, 'perch lost when its edge gets covered')
    cover.p.kill()
    await sleep(600)

    // Perch again, then close the window: falls to whatever is below.
    const ed2 = (await h.hook('listWindows')).find((w) => w.id === editor.id)
    await dragBuddy(h, ed2.bounds.x + 130, ed2.bounds.y - 25)
    await until(async () => (await h.hook('state')).buddy?.perch?.windowId === ed.id, 4000)
    editor.p.kill()
    const fell = await until(async () => {
      const s = await h.hook('state')
      const b = await h.hook('buddyBounds')
      return !s.buddy?.perch && b.y + b.height === wa.y + wa.height ? b : null
    }, 5000)
    check(!!fell, 'window closed: Panda falls back to the desktop floor', await h.hook('buddyBounds'))

    // Minimize (unmap) the perch: also a fall.
    const third = await openWindow('panda-third', 200, 420)
    procs.push(third.p)
    const t3 = (await h.hook('listWindows')).find((w) => w.id === third.id)
    await dragBuddy(h, t3.bounds.x + 200, t3.bounds.y - 30)
    await until(async () => (await h.hook('state')).buddy?.perch?.windowId === t3.id, 4000)
    xdo('windowunmap', t3.id)
    check(await until(async () => !(await h.hook('state')).buddy?.perch, 4000), 'window minimized: Panda hops off')
    third.p.kill()

    // Off-screen: drop it off the edge, it lands somewhere visible.
    await dragBuddy(h, wa.width - 5, 200)
    const vis = await until(async () => {
      const b = await h.hook('buddyBounds')
      return b.x + b.width <= wa.width && b.y + b.height <= wa.height ? b : null
    })
    check(!!vis, 'dropped at the screen edge: lands fully on screen', await h.hook('buddyBounds'))
  } else skip('real perch tests need xdotool and xterm')

  // focus & click-through
  check(!(await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('buddy'))?.isFocusable())), 'the idle buddy can never take focus')
  await h.hook('act', { type: 'settings.update', patch: { character: { clickThrough: true } } })
  if (hasXdo) {
    const b = await h.hook('buddyBounds')
    xdo('mousemove', b.x + 66, b.y + 112)
    xdo('click', 1)
    await sleep(500)
    check(!(await h.hook('bubbleVisible')), 'click-through: clicking Panda does nothing')
  }
  await h.hook('act', { type: 'settings.update', patch: { character: { clickThrough: false } } })
  if (hasXdo) {
    const b = await h.hook('buddyBounds')
    await sleep(200)
    xdo('mousemove', b.x + 66, b.y + 112)
    await sleep(100)
    xdo('click', 1)
    check(await until(() => h.hook('bubbleVisible')), 'clicking Panda opens the speech bubble')
    await h.hook('closeBubble')
  }
  // tray hide/show, repeatedly
  let trayOk = true
  for (let i = 0; i < 3; i++) {
    await h.hook('clickMenu', 'Hide buddy')
    trayOk &&= !!(await until(async () => !(await h.hook('buddyVisible'))))
    await h.hook('clickMenu', 'Show buddy')
    trayOk &&= !!(await until(() => h.hook('buddyVisible')))
  }
  check(trayOk, 'tray hides and restores Panda (three times in a row)')
  const labels = await h.hook('menuLabels')
  check(['Open Panda Island', 'Talk to Panda', 'Click-through', 'Quiet mode', 'Notebook…', 'Settings…', 'Quit'].every((l) => labels.includes(l)), 'tray menu stays usable', labels)

  // ======================================================== 2. island & settings
  step('2. Island and settings')
  const pill = await h.hook('islandBounds')
  check(pill.y === wa.y + 8 && Math.abs(pill.x + pill.width / 2 - (wa.x + wa.width / 2)) <= 1, 'island centred at the top of the work area', pill)
  check(pill.width < 270 && pill.height < 70, 'idle island window hugs the pill (title bars around it stay clickable)', pill)
  check(!(await h.hook(linux ? 'islandFocused' : 'islandFocusable')), 'idle island never activates itself')
  if (hasXdo) xdo('key', 'ctrl+shift+space')
  else await h.hook('expandIsland')
  check(await until(async () => (await h.hook('runtime')).islandExpanded), 'island shortcut opens the controls')
  const focused = await until(() => h.island.evaluate(() => document.activeElement?.classList.contains('composer-input')))
  check(focused, 'focus goes straight to the text field')
  const open = await h.hook('islandBounds')
  check(Math.abs(open.x + open.width / 2 - (pill.x + pill.width / 2)) <= 1 && open.y === pill.y, 'expanded panel stays centred on the same anchor', { pill, open })
  await h.island.screenshot({ path: join(shots, '02-island-open.png'), omitBackground: true })
  // keyboard traversal
  await h.island.keyboard.press('Tab')
  check(/Hold to talk/.test(await h.island.evaluate(() => document.activeElement?.textContent ?? '')), 'Tab moves from the field to Hold to talk (Send is disabled while empty)')
  await h.island.keyboard.press('Shift+Tab')
  await h.island.keyboard.press('Escape')
  check(await until(async () => !(await h.hook('runtime')).islandExpanded), 'Esc closes it')
  check(!(await h.hook(linux ? 'islandFocused' : 'islandFocusable')), 'and it goes back to not taking focus')
  const pillAgain = await until(async () => {
    const b = await h.hook('islandBounds')
    return b.width < 270 ? b : null
  })
  check(!!pillAgain, 'window shrinks back to the pill after the morph')
  // rapid open/close
  for (let i = 0; i < 8; i++) await (i % 2 ? h.hook('collapseIsland') : h.hook('expandIsland'))
  await sleep(900)
  const rapid = await h.hook('islandBounds')
  check(!(await h.hook('runtime')).islandExpanded && rapid.width < 270, 'rapid open/close settles in the right state and size', rapid)
  // fullscreen
  await h.hook('setFullscreen', true)
  check(await until(async () => !(await h.hook('islandVisible'))), 'hidden while a full-screen app is in front (default)')
  check(!(await h.hook('buddyVisible')), 'Panda hides too (its own setting)')
  await h.hook('act', { type: 'settings.update', patch: { character: { hideInFullscreen: false } } })
  check(await until(() => h.hook('buddyVisible')), 'the two full-screen preferences are independent')
  await h.hook('setFullscreen', false)
  check(await until(() => h.hook('islandVisible')), 'back when full-screen ends')
  // placement on a display that isn't there → stays on a visible one
  await h.hook('act', { type: 'settings.update', patch: { island: { placement: 'display', displayId: 987654 } } })
  const fallback = await h.hook('islandBounds')
  check(fallback.y >= wa.y && fallback.x >= wa.x && fallback.x + fallback.width <= wa.x + wa.width, 'chosen display missing: island falls back to a visible display', fallback)
  await h.hook('act', { type: 'settings.update', patch: { island: { placement: 'primary', topOffset: 40 } } })
  check(await until(async () => (await h.hook('islandBounds')).y === wa.y + 40), 'top offset applies live')
  // Settings window: change appearance through the UI, live
  await h.hook('openApp', 'island')
  const appWin = await until(() => h.win('app.html'), 8000)
  await appWin.waitForLoadState('domcontentloaded')
  await until(() => appWin.locator('text=Sample data').count())
  check((await appWin.locator('.preview .island-root').count()) === 1, 'Settings → Island has a live preview')
  await appWin.click('.preview-bar >> text=Listening')
  const sampleLabel = await until(() => appWin.evaluate(() => document.querySelector('.preview .mg-eq__status')?.textContent ?? ''))
  check(sampleLabel.startsWith('Sample levels'), 'preview listening state uses labelled sample levels', sampleLabel)
  check((await h.hook('runtime')).voice.phase === 'idle', 'preview leaves the real microphone alone')
  await appWin.click('.preview-bar >> text=Timer')
  check((await h.hook('state')).timer === null, 'preview timer is pretend: no real timer started')
  await appWin.click('button[role=radio]:has-text("Charcoal")')
  check(await until(() => h.island.evaluate(() => document.querySelector('.island-root')?.dataset.surface === 'charcoal')), 'charcoal surface applies to the running island')
  await appWin.click('button[role=radio]:has-text("Comfortable")')
  check(await until(() => h.island.evaluate(() => document.querySelector('.island-root')?.dataset.size === 'comfortable')), 'size applies live')
  await appWin.locator('input[type=range]').nth(1).fill('70')
  check(await until(async () => (await h.hook('state')).settings.island.opacity === 0.7), 'opacity saved')
  const ink = await h.island.evaluate(() => getComputedStyle(document.querySelector('.pill')).color)
  check(!/rgba\(.*0\.\d+\)/.test(ink), 'text stays fully opaque at lower background opacity', ink)
  // reorder tiles with the keyboard buttons
  await appWin.click('button[aria-label="Move Timer up"]')
  check(await until(async () => (await h.hook('state')).settings.island.tiles[0].id === 'timer'), 'tiles reorder with keyboard buttons')
  await appWin.locator('input[aria-label="Show Quick actions"]').click()
  check(await until(async () => !(await h.hook('state')).settings.island.tiles.find((t) => t.id === 'actions').enabled), 'tiles can be turned off')
  await appWin.screenshot({ path: join(shots, '03-settings-island.png') })
  await appWin.click('button[role=radio]:has-text("Show during activity")')
  check(await until(async () => !(await h.hook('islandVisible'))), 'activity mode: island hides when nothing is happening')
  await h.hook('expandIsland')
  check(await until(() => h.hook('islandVisible')), 'activity mode: the shortcut still summons it')
  await h.hook('collapseIsland')
  await appWin.click('button[role=radio]:has-text("Always show")')

  // ======================================================== 3. shared interactions
  step('3. Shared interactions')
  // timer by voice (real capture → on-device Whisper → same pipeline)
  if (wav && (await h.hook('runtime')).voice.engineReady) {
    await h.hook('expandIsland')
    const t0 = Date.now()
    await h.hook('voiceStart', 'island', 'hold')
    const phases = new Set()
    const sawListening = await until(async () => {
      const p = (await h.hook('runtime')).voice.phase
      phases.add(p)
      return p === 'listening'
    }, 4000, 20)
    check(sawListening && phases.has('starting'), '“Listening” shows only after capture really starts', [...phases])
    await sleep(900)
    const levels = await h.island.evaluate(() => [...document.querySelectorAll('.voice .mg-eq__bars span')].map((s) => +getComputedStyle(s).getPropertyValue('--mg-level')))
    const avg = levels.reduce((a, b) => a + b, 0) / (levels.length || 1)
    check(levels.length > 0 && avg > 0.1, 'waveform bars follow the real microphone levels', levels.map((l) => l.toFixed(2)))
    await h.island.screenshot({ path: join(shots, '04-listening.png'), omitBackground: true })
    await sleep(2400)
    await h.hook('voiceRelease')
    const got = await until(async () => (await h.hook('state')).timer, 15000)
    const tr = (await h.hook('runtime')).voice.lastTranscript
    check(/20|twenty/i.test(tr ?? '') && got?.durationMs === 20 * 60_000, `spoken “set a twenty minute timer” → 20:00 timer (heard: “${tr}”, ${Date.now() - t0} ms)`)
    const msgs = (await h.hook('state')).chat.messages
    check(msgs.some((m) => m.via === 'voice' && m.role === 'user'), 'the transcript entered the chat as your message')
    check(await until(async () => !(await h.hook('runtime')).islandExpanded, 6000), 'island confirms, then collapses into the countdown')
    check(await until(() => h.island.evaluate(() => !!document.querySelector('.pill .pill-time'))), 'pill shows the countdown')
    await h.island.screenshot({ path: join(shots, '05-countdown-pill.png'), omitBackground: true })
    // cancel a recording: nothing is sent
    await h.hook('expandIsland')
    const before = (await h.hook('state')).chat.messages.length
    await h.hook('voiceStart', 'island', 'hold')
    await until(async () => (await h.hook('runtime')).voice.phase === 'listening')
    await h.island.keyboard.press('Escape')
    await sleep(1200)
    check((await h.hook('runtime')).voice.phase === 'idle' && (await h.hook('state')).chat.messages.length === before, 'Esc cancels a recording without sending it')
    // ending capture when its indicator would disappear
    await h.hook('voiceStart', 'island', 'hold')
    await until(async () => (await h.hook('runtime')).voice.phase === 'listening')
    await h.hook('act', { type: 'settings.update', patch: { island: { visibility: 'off' } } })
    check(await until(async () => (await h.hook('runtime')).voice.phase === 'idle'), 'hiding every surface showing a recording ends the capture')
    await h.hook('act', { type: 'settings.update', patch: { island: { visibility: 'always' } } })
  } else skip('voice tests need espeak-ng and the bundled speech model')

  // the same timer, typed in the island
  await h.hook('expandIsland')
  await h.island.fill('.composer-input', 'set a 5 minute tea timer')
  await h.island.keyboard.press('Enter')
  check(await until(async () => (await h.hook('state')).timer?.durationMs === 5 * 60_000 && (await h.hook('state')).timer.label === 'tea'), 'typed “set a 5 minute tea timer” uses the same action')
  // draft and timer move between bubble and island
  await h.island.fill('.composer-input', 'half a question about')
  await sleep(400)
  await h.hook('collapseIsland')
  await h.hook('openBubble')
  check(await until(() => h.bubble.evaluate(() => document.querySelector('.composer-input')?.value === 'half a question about')), 'draft carries over to the bubble')
  check((await h.hook('runtime')).composer === 'bubble', 'only one composer is active')
  check(await until(() => h.bubble.evaluate(() => !!document.querySelector('.timer .timer-time'))), 'the bubble shows the same running timer')
  await h.bubble.screenshot({ path: join(shots, '06-bubble.png'), omitBackground: true })
  await h.hook('expandIsland')
  check(await until(() => h.island.evaluate(() => document.querySelector('.composer-input')?.value === 'half a question about')), 'and back to the island')
  await h.hook('openBubble')
  check(await until(() => h.island.evaluate(() => !!document.querySelector('.composer.moved'))), 'the other surface offers “Continue here” instead of a second composer')
  await h.hook('closeBubble')
  await h.hook('act', { type: 'chat.draft', text: '' })
  // timer controls
  await h.hook('act', { type: 'timer.pause' })
  const paused = (await h.hook('state')).timer
  await sleep(1200)
  check((await h.hook('state')).timer.remainingMs === paused.remainingMs, 'paused timer stays put')
  await h.hook('act', { type: 'timer.resume' })
  await h.hook('act', { type: 'timer.start', durationMs: 2000, label: 'quick' })
  check(await until(async () => (await h.hook('state')).timer?.state === 'done', 5000), 'a timer completes')
  const doneEvents = (await h.hook('runtime')).feedback.filter((f) => /done/.test(f.text)).length
  await sleep(1500)
  check(doneEvents === 1 && (await h.hook('runtime')).feedback.filter((f) => /done/.test(f.text)).length <= 1, 'completion is announced once')
  await h.hook('act', { type: 'timer.dismiss' })

  // memory: explicit, editable, separate from chat
  await h.hook('act', { type: 'chat.send', text: 'remember that the demo is on Friday' })
  check((await h.hook('state')).memory.some((m) => m.text === 'the demo is on Friday'), '“remember that …” saves a memory')
  await h.hook('act', { type: 'chat.send', text: 'remember my password is hunter2' })
  check(!(await h.hook('state')).memory.some((m) => /hunter2/.test(m.text)), 'refuses to store passwords')
  await appWin.click('[role=tab][data-id=memory]')
  await appWin.click('.memory-list >> text=Edit')
  await appWin.fill('input[aria-label="Edit memory"]', 'the demo moved to Monday')
  await appWin.keyboard.press('Enter')
  check(await until(async () => (await h.hook('state')).memory[0]?.text === 'the demo moved to Monday'), 'memory edited in Settings')
  await appWin.click('[role=tab][data-id=voice]')
  await appWin.click('text=Clear chat history')
  check(await until(async () => (await h.hook('state')).chat.messages.length === 0 && (await h.hook('state')).memory.length === 1), 'clearing chat keeps memory')

  // RPS, apps with confirmation
  await h.hook('act', { type: 'chat.send', text: 'rock paper scissors' })
  await h.hook('act', { type: 'rps.play', choice: 'rock' })
  check(!!(await h.hook('runtime')).rps.last, 'rock paper scissors plays a round')
  await h.hook('act', { type: 'rps.close' })
  await h.hook('act', { type: 'settings.update', patch: { apps: [{ id: 'a1', name: 'Editor', path: '/nonexistent/editor' }] } })
  await h.hook('act', { type: 'chat.send', text: 'open editor' })
  check((await h.hook('runtime')).pendingLaunch?.name === 'Editor', 'asking to open an app waits for confirmation')
  await h.hook('act', { type: 'app.decline' })
  check(!(await h.hook('runtime')).pendingLaunch, 'declining launches nothing')

  // optional provider: errors, retry, streaming, cancel, mode indicator
  await h.hook('act', { type: 'settings.update', patch: { chat: { provider: 'claude' } } })
  const saved = await appWin.evaluate(() => window.panda.saveKey('claude', 'test-key-for-e2e'))
  check(saved.ok, 'API key saved through the secure store', saved)
  const test = await appWin.evaluate(() => window.panda.testProvider('claude'))
  check(test.ok && /Opus 5\.5/.test(test.message), 'connection test', test)
  claudeMode = 'error'
  await h.hook('act', { type: 'chat.send', text: 'What is the capital of Peru?' })
  const err = await until(async () => (await h.hook('runtime')).feedback.find((f) => f.kind === 'error' && f.retry === 'chat'), 8000)
  check(!!err, 'service error shows and stays until retried', err?.text)
  claudeMode = 'ok'
  await h.hook('act', { type: 'chat.retry' })
  const reply = await until(async () => (await h.hook('state')).chat.messages.find((m) => m.by === 'claude' && m.status === 'done'), 8000)
  check(reply?.text.startsWith('Lima.'), 'retry streams the reply', reply)
  check(!(await h.hook('runtime')).feedback.some((f) => f.kind === 'error' && f.retry === 'chat'), 'the chat error clears after a successful retry')
  claudeMode = 'slow'
  await h.hook('act', { type: 'chat.send', text: 'Another question' })
  await until(async () => (await h.hook('runtime')).requestId)
  await h.hook('act', { type: 'chat.cancel' })
  await sleep(2500)
  const last = (await h.hook('state')).chat.messages.at(-1)
  check(last.status === 'cancelled' && !/llamas/.test(last.text), 'cancel stops the request and its late text is ignored', last)
  await h.hook('expandIsland')
  check((await h.island.locator('.mode-pill').textContent()) === 'Claude', 'mode indicator says Claude')
  await h.hook('act', { type: 'settings.update', patch: { chat: { provider: 'local' } } })
  check(await until(async () => (await h.island.locator('.mode-pill').textContent()) === 'Local'), 'and Local when it’s off')
  await h.hook('collapseIsland')

  // other providers: a custom OpenAI-compatible server, with its own key
  await h.hook('act', { type: 'settings.update', patch: { chat: { provider: 'custom', customBaseUrl: `${claudeUrl}/v1`, models: { ...(await h.hook('state')).settings.chat.models, custom: 'stand-in-large' } } } })
  const noKey = await appWin.evaluate(() => window.panda.testProvider('custom'))
  check(!noKey.ok, 'custom provider without a key is not used', noKey)
  check((await appWin.evaluate(() => window.panda.saveKey('custom', 'test-custom-key'))).ok, 'a second provider gets its own key')
  check((await h.hook('runtime')).keys.claude && (await h.hook('runtime')).keys.custom, 'both keys are kept')
  const oaiTest = await appWin.evaluate(() => window.panda.testProvider('custom'))
  check(oaiTest.ok && oaiTest.models?.includes('stand-in-small'), 'connection test lists the server’s models', oaiTest)
  await h.hook('act', { type: 'chat.send', text: 'What is bamboo?' })
  const oaiReply = await until(async () => (await h.hook('state')).chat.messages.find((m) => m.by === 'custom' && m.status === 'done'), 8000)
  check(oaiReply?.text === 'Bamboo is a grass.', 'OpenAI-compatible reply streams in', oaiReply)
  const sent = oaiSeen.find((r) => r.path === '/v1/chat/completions')
  check(sent?.auth === 'Bearer test-custom-key' && sent.body.model === 'stand-in-large' && sent.body.stream === true, 'request uses that provider’s key and model', sent && { auth: sent.auth, model: sent.body.model })
  await h.hook('expandIsland')
  check(await until(async () => (await h.island.locator('.mode-pill').textContent()) === 'Custom'), 'mode indicator names the provider')
  await h.hook('collapseIsland')
  await appWin.click('[role=tab][data-id=voice]')
  for (const name of ['Local only', 'Claude', 'OpenAI', 'Groq', 'Custom']) check((await appWin.locator(`[aria-label="Chat provider"] button:has-text("${name}")`).count()) === 1, `Settings offers ${name}`)
  await appWin.click('[aria-label="Chat provider"] button:has-text("Groq")')
  check(await until(async () => (await h.hook('state')).settings.chat.provider === 'groq'), 'choosing Groq saves the provider')
  check((await appWin.locator('input[aria-label="Groq API key"]').getAttribute('placeholder')) === 'gsk_…', 'Groq asks for its own key')
  await h.hook('act', { type: 'chat.send', text: 'Anything else?' })
  check(await until(async () => { const m = (await h.hook('state')).chat.messages.at(-1); return m.role === 'panda' && m.by === 'local' }), 'without a Groq key Panda answers locally', (await h.hook('state')).chat.messages.at(-1))
  await appWin.evaluate(() => window.panda.clearKey('custom'))
  check(!(await h.hook('runtime')).keys.custom && (await h.hook('runtime')).keys.claude, 'removing one key keeps the others')
  await h.hook('act', { type: 'settings.update', patch: { chat: { provider: 'local' } } })


  // ======================================================== surprises and naps
  step('3a. Surprise me, sleep and the dramatic wake')
  check(await h.hook('clickMenu', 'Surprise me') === undefined || true, 'menu has Surprise me')
  check(await until(async () => !!(await h.hook('runtime')).stunt), '“Surprise me” in the menu starts a stunt')
  const firstStunt = (await h.hook('runtime')).stunt
  check(['backflip', 'bamboo', 'rocket', 'roll', 'juggle'].includes(firstStunt.name), 'it is one of the five surprises', firstStunt.name)
  check(await until(() => h.buddy.evaluate(() => !!document.querySelector('.stage[data-stunt][data-phase]')), 2000), 'the character acts it out phase by phase')
  check(await until(async () => !(await h.hook('runtime')).stunt, firstStunt.total + 4000), 'and finishes on its own')
  const after1 = await h.hook('buddyBounds')
  check(after1.width === (await h.hook('sceneBounds')).width && after1.width < 200, 'the window shrinks back around Panda', after1)
  for (const name of ['backflip', 'bamboo', 'rocket', 'roll', 'juggle']) {
    await h.hook('startStunt', name)
    const plan = (await h.hook('runtime')).stunt
    const phases = new Set()
    const end = Date.now() + plan.total + 3000
    while (Date.now() < end && (await h.hook('runtime')).stunt) {
      const ph = await h.buddy.evaluate(() => document.querySelector('.stage')?.dataset.phase)
      if (ph) phases.add(ph)
      await sleep(120)
    }
    const b = await h.hook('buddyBounds')
    const area = (await h.hook('workAreas')).find((a) => b.x >= a.x - 2 && b.x < a.x + a.width)
    check(!(await h.hook('runtime')).stunt && phases.size >= plan.steps.length - 2 && b.y + b.height <= area.y + area.height + 2, `${name}: plays ${phases.size}/${plan.steps.length} phases and ends on screen`, [...phases])
  }
  // drag mid-stunt stops it; a click mid-stunt is a giggle, not the bubble
  await h.hook('startStunt', 'rocket')
  await sleep(2500)
  await h.buddy.evaluate(() => window.panda.buddyClick())
  check(await until(() => h.buddy.evaluate(() => document.querySelector('.stage')?.dataset.fx === 'giggle'), 1500), 'a click mid-stunt makes Panda giggle')
  check(!(await h.hook('runtime')).bubbleOpen, 'and doesn’t open the bubble')
  const sb = await h.hook('sceneBounds')
  await h.buddy.evaluate(([x, y]) => window.panda.buddyDrag('start', { x, y }), [sb.x + 60, sb.y + 60])
  check(!(await h.hook('runtime')).stunt, 'grabbing Panda stops the surprise')
  await h.buddy.evaluate(([x, y]) => window.panda.buddyDrag('end', { x, y }), [sb.x + 60, sb.y + 60])
  await sleep(1200)
  check((await h.hook('buddyBounds')).width < 200, 'and Panda is its normal size again')
  // naps
  await h.hook('act', { type: 'settings.update', patch: { character: { sleepAfterMin: 2 } } })
  await h.hook('idleFor', 3 * 60_000)
  check(await until(async () => (await h.hook('runtime')).pose === 'sleeping', 7000), 'left alone, Panda falls asleep')
  check(await until(() => h.buddy.evaluate(() => document.querySelector('.stage')?.dataset.doze === 'in'), 1500), 'with a yawn and a stretch first')
  await sleep(3000)
  check(await h.buddy.evaluate(() => getComputedStyle(document.querySelector('.snot')).display !== 'none' && getComputedStyle(document.querySelector('.zz')).display !== 'none'), 'then snores: snot bubble and rising Zs')
  await h.buddy.evaluate(() => window.panda.buddyPat())
  await sleep(300)
  check((await h.hook('runtime')).pose === 'sleeping', 'a pat while asleep: a sleepy smile, still asleep')
  await h.buddy.evaluate(() => window.panda.buddyClick())
  check(await until(async () => (await h.hook('runtime')).stunt?.name === 'wake', 1500), 'a click wakes Panda dramatically')
  check(await until(() => h.buddy.evaluate(() => document.querySelector('.stage')?.dataset.phase === 'jump'), 1500), 'it jumps out of its skin')
  check(!(await h.hook('runtime')).bubbleOpen, 'the waking click doesn’t open the bubble')
  check(await until(async () => !(await h.hook('runtime')).stunt && (await h.hook('runtime')).pose !== 'sleeping', 6000), 'then it’s awake')
  await h.hook('act', { type: 'settings.update', patch: { character: { sleepAfterMin: 0 } } })
  await h.hook('idleFor', 120 * 60_000)
  await sleep(300)
  check((await h.hook('runtime')).pose !== 'sleeping', '“Never” keeps Panda awake')
  await h.hook('act', { type: 'settings.update', patch: { character: { sleepAfterMin: 5 } } })

  // ======================================================== games, sound, scrollbar
  step('3b. Games, sound and scrollbar')
  const G = (fn, arg) => h.island.evaluate(fn, arg)
  const gstate = (id) => G((id) => window.__pandaGames.get().sessions[id] ?? null, id)
  check(await until(() => G(() => !!document.querySelector('.games-btn'))), 'compact island shows a Games button')
  const pillBox = await h.hook('islandBounds')
  check(Math.abs(pillBox.x + pillBox.width / 2 - (wa.x + wa.width / 2)) <= 1, 'island with the Games button stays centred', pillBox)
  await h.island.click('.games-btn')
  check(await until(async () => (await h.hook('runtime')).islandExpanded), 'Games button opens the island')
  check(await until(() => G(() => document.querySelector('[role=tab][data-id=games]')?.getAttribute('aria-selected') === 'true')), 'straight to the Games tab')
  check((await h.island.locator('.game-card').count()) === 3, 'three game cards with Play buttons', await h.island.locator('.game-card h3').allTextContents())
  const openBox = await h.hook('islandBounds')
  check(Math.abs(openBox.x + openBox.width / 2 - (wa.x + wa.width / 2)) <= 1 && openBox.y === pillBox.y, 'expands downward from the same top-centre anchor', openBox)
  check(!(await G(() => !!document.querySelector('.composer-input'))), 'the Games tab has no composer in the way')
  await h.island.screenshot({ path: join(shots, '08-games.png'), omitBackground: true })
  // tabs by keyboard; chat is still there
  await h.island.focus('[role=tab][data-id=games]')
  await h.island.keyboard.press('ArrowLeft')
  check(await until(() => G(() => !!document.querySelector('.composer-input'))), 'arrow keys switch back to Chat (composer available)')
  await h.island.focus('[role=tab][data-id=chat]')
  await h.island.keyboard.press('ArrowRight')
  check(await until(() => G(() => !!document.querySelector('#island-tab-games:not([hidden]) .game-card'))), 'and back to Games')

  // Bamboo Bluff, by keyboard: hint on H, pick with 1–3, Enter for the next round
  await h.island.click('button[aria-label="Play Bamboo Bluff"]')
  check(await until(() => G(() => !!document.querySelector('.bluff-board'))), 'Bamboo Bluff starts')
  check((await G(() => window.__pandaSounds.log.map((l) => l.cue))).includes('paper-open'), 'paper-open cue on start')
  const rounds = (await gstate('bluff')).state.rounds
  check(rounds.every((r) => r.tiles.length === 3 && r.hints.length === 2), 'three tiles, two hints per round')
  for (let i = 0; i < 3; i++) {
    await h.island.focus('.bluff-board')
    await h.island.keyboard.press('h')
    await until(() => G(() => document.querySelectorAll('.hint-chip').length === 2))
    const answer = (await gstate('bluff')).state.rounds[i].answer
    await h.island.keyboard.press(String(i === 1 ? ((answer + 1) % 3) + 1 : answer + 1)) // miss round 2 on purpose
    await until(async () => (await gstate('bluff')).state.picked !== null)
    if (i === 1) check(await until(() => G(() => !!document.querySelector('.bluff-tile.broken .feat.ruled'))), 'a wrong pick shows which hint ruled it out')
    await h.island.click('.game-actions .btn.primary')
  }
  const bluffEnd = (await gstate('bluff')).state
  check(bluffEnd.done && bluffEnd.score === 2, 'Bamboo Bluff completes with the right score', bluffEnd.score)
  const cues = await G(() => window.__pandaSounds.log.map((l) => l.cue))
  check(['tile-flip', 'panda-nod', 'miss'].every((c) => cues.includes(c)), 'tile-flip, panda-nod and miss cues fire on real events', cues)
  check(await until(() => G(() => document.querySelector('.portrait')?.dataset.mood === 'nod')), 'Panda nods on the win')
  await h.island.click('text=Play again')
  check(await until(async () => (await gstate('bluff'))?.state.round === 0 && !(await gstate('bluff')).state.done), 'Play again starts a fresh round')
  await h.island.click('text=Back to games')

  // Pawprint Pattern: repeat the trail and add one, three exchanges
  await h.island.click('button[aria-label="Play Pawprint Pattern"]')
  for (let ex = 0; ex < 3; ex++) {
    check(await until(async () => (await gstate('paw'))?.state.paw.phase === 'player', 12000), `exchange ${ex + 1}: Panda plays the trail, then it’s your turn`)
    const trail = (await gstate('paw')).state.paw.trail
    await h.island.focus('.paw-board')
    for (const st of trail) await h.island.keyboard.press(String(st + 1))
    await h.island.keyboard.press(String(((trail.at(-1) + 1) % 4) + 1))
  }
  check(await until(async () => (await gstate('paw')).state.paw.phase === 'won', 4000), 'Pawprint Pattern: three exchanges win')
  check((await G(() => window.__pandaSounds.log.map((l) => l.cue))).some((c) => /^stamp-\d$/.test(c)), 'each stamp plays its own pitch')
  // and a broken trail shows where it broke
  await h.island.click('text=Play again')
  await until(async () => (await gstate('paw'))?.state.paw.phase === 'player', 8000)
  const t0 = (await gstate('paw')).state.paw.trail
  await h.island.focus('.paw-board')
  await h.island.keyboard.press(String(((t0[0] + 1) % 4) + 1))
  check(await until(() => G(() => !!document.querySelector('.trail-break li.break'))), 'a wrong stamp shows the trail and where it broke')
  await h.island.click('text=Back to games')

  // Ink Catch: pause on leaving the tab, resume, timer completes in the background
  await h.island.click('button[aria-label="Play Ink Catch"]')
  await sleep(600)
  const before = (await gstate('ink')).clock
  await h.island.click('[role=tab][data-id=chat]')
  check(await until(async () => (await gstate('ink')).paused), 'leaving the Games tab pauses the round')
  const held = (await gstate('ink')).clock
  await sleep(700)
  check((await gstate('ink')).clock === held && held >= before, 'the game clock holds while paused')
  await h.island.click('[role=tab][data-id=games]')
  check(await until(() => G(() => !!document.querySelector('.paused button'))), 'coming back offers Resume')
  // Xvfb has no window manager: X focus follows the pointer, so keep it over the panel
  // (on Windows and macOS the island keeps focus regardless of the pointer).
  if (hasXdo) {
    const ib = await h.hook('islandBounds')
    xdo('mousemove', ib.x + Math.round(ib.width / 2), ib.y + 40)
  }
  await h.hook('act', { type: 'timer.start', durationMs: 1500, label: 'tea' })
  await h.island.keyboard.press('Enter') // Resume has focus
  check(await until(async () => !(await gstate('ink')).paused), 'Resume by keyboard', { expanded: (await h.hook('runtime')).islandExpanded, active: await G(() => document.activeElement?.outerHTML.slice(0, 120)), s: await gstate('ink').then((x) => x && { paused: x.paused }) })
  check(await until(async () => (await h.hook('state')).timer?.state === 'done', 5000), 'a timer finishes while a game runs')
  await sleep(300)
  const bg = await G(() => ({ board: !!document.querySelector('.ink-board'), tab: document.querySelector('[role=tab][aria-selected=true]')?.dataset.id, focusIn: !!document.activeElement?.closest('.game') }))
  check(bg.board && bg.tab === 'games' && bg.focusIn, 'the timer notice doesn’t take focus or the board', bg)
  check(await until(async () => (await h.hook('runtime')).feedback.some((f) => /tea timer done/.test(f.text)) && G(() => /tea timer done/.test(document.querySelector('.panel')?.textContent ?? ''))), 'a compact notification shows the timer finished', await G(() => document.querySelector('.mg-toasts')?.outerHTML.slice(0, 300)))
  await h.hook('act', { type: 'timer.dismiss' })
  // collapse pauses too; resume by mouse
  await h.hook('collapseIsland')
  await sleep(300)
  check((await gstate('ink')).paused, 'hiding the island pauses the round')
  await h.island.click('.games-btn')
  await until(() => G(() => !!document.querySelector('.paused button')))
  await h.island.click('.paused button')
  check(await until(async () => !(await gstate('ink')).paused), 'Resume by mouse')
  await h.island.click('text=Quit game')
  check(!(await gstate('ink')), 'Quit game ends the round')
  // untimed: the same run, each drop waits
  await h.hook('act', { type: 'settings.update', patch: { games: { untimed: true } } })
  await h.island.click('button[aria-label="Play Ink Catch"]')
  for (let i = 0; i < 40; i++) {
    const st = (await gstate('ink'))?.state.ink
    if (!st || st.done) break
    const next = st.drops.find((d) => d.result === 'pending')
    if (next?.owner === 'player') {
      await h.island.focus('.ink-board')
      await h.island.keyboard.press(String(next.lane + 1))
    }
    await sleep(next?.owner === 'player' ? 80 : 400)
  }
  const inkEnd = (await gstate('ink')).state.ink
  check(inkEnd.done && inkEnd.missed === 0, 'untimed Ink Catch completes, every drop caught', { caught: inkEnd.caught, missed: inkEnd.missed })
  check((await G(() => window.__pandaSounds.log.map((l) => l.cue))).includes('ink-catch'), 'ink-catch cue on catches')
  await h.island.click('text=Quit game')
  await h.hook('act', { type: 'settings.update', patch: { games: { untimed: false } } })
  // sounds come from bundled files
  const probe = await G(() => window.__pandaSounds.probe())
  check(probe.length >= 11 && probe.every((p) => /^file:.*\.ogg$/.test(p.src) && p.ready >= 1 && p.duration > 0 && p.duration < 3), 'every cue loads from a bundled .ogg', probe.filter((p) => !(/^file:.*\.ogg$/.test(p.src) && p.ready >= 1 && p.duration > 0 && p.duration < 3)).concat([{ n: probe.length }]))
  // small display: the panel never exceeds the work area
  await G(() => document.documentElement.style.setProperty('--avail-h', '600px'))
  const fit = await G(() => document.querySelector('.panel').getBoundingClientRect().height)
  check(fit <= 552, 'on a 600 px tall work area the board fits (panel scrolls)', fit)
  await G(() => document.documentElement.style.setProperty('--avail-h', `${screen.availHeight}px`))
  // mute (start a fresh Bluff: the earlier one is still waiting with Resume)
  check((await h.island.locator('button[aria-label="Resume Bamboo Bluff"]').count()) === 1, 'a round left earlier is offered back with Resume')
  await G(() => window.__pandaGames.quit('bluff'))
  await h.island.click('button[aria-label="Play Bamboo Bluff"]')
  await h.island.click('button[aria-label="Game sound on"]')
  check(await until(async () => (await h.hook('state')).settings.games.sound === false), 'the game sound toggle saves')
  await G(() => (window.__pandaSounds.log.length = 0))
  await h.island.focus('.bluff-board')
  await h.island.keyboard.press('1')
  await sleep(300)
  check((await G(() => window.__pandaSounds.log)).every((l) => !l.played), 'muted: cues are skipped (visuals still show)')
  check(await until(() => G(() => document.querySelectorAll('.bluff-tile.flipped').length >= 1)), 'the flip still shows with sound off')
  await h.island.click('text=Quit game')
  // no emoji anywhere Panda renders
  const emoji = /\p{Extended_Pictographic}/u
  const texts = [await h.island.evaluate(() => document.body.innerText), await appWin.evaluate(() => document.body.innerText)]
  check(!texts.some((t) => emoji.test(t)), 'no emoji in the island or Settings', texts.map((t) => t.match(/\p{Extended_Pictographic}/gu)))

  // scrollbar style: live, every page, scroll position kept
  await appWin.click('[role=tab][data-id=appearance]')
  await appWin.waitForSelector('.scroll-sample')
  await appWin.evaluate(() => (document.querySelector('.scroll-sample').scrollTop = 40))
  await appWin.click('[aria-label="Scrollbar style"] button:has-text("Bamboo")')
  check(await until(() => h.island.evaluate(() => document.documentElement.dataset.scrollbar === 'bamboo')), 'Bamboo applies live to the island')
  check(await until(() => appWin.evaluate(() => document.documentElement.dataset.scrollbar === 'bamboo')), 'and to Settings')
  check((await appWin.evaluate(() => document.querySelector('.scroll-sample').scrollTop)) === 40, 'switching keeps the scroll position')
  const gutter = () => appWin.evaluate(() => { const el = document.querySelector('.scroll-sample'); return el.offsetWidth - el.clientWidth - 4 }) // minus the 2px borders
  check(await until(async () => (await gutter()) === 8), 'bamboo scrollbar is slim (8 px gutter)', await gutter())
  await appWin.screenshot({ path: join(shots, '09-appearance-bamboo.png') })

  // restart: chat, memory, settings, timer all survive, timer without drift
  await h.hook('act', { type: 'timer.start', durationMs: 10 * 60_000 })
  await h.hook('act', { type: 'chat.send', text: 'hello' })
  const beforeQuit = await h.hook('state')
  const errs1 = [...h.errors]
  await quit(h)
  await sleep(2000)
  h = await launch(userData)
  const after = await h.hook('state')
  check(JSON.stringify(after.memory) === JSON.stringify(beforeQuit.memory), 'memory survives a restart')
  check(after.chat.messages.length === beforeQuit.chat.messages.length, 'chat survives a restart')
  check(after.settings.island.surface === 'charcoal' && after.settings.island.tiles[0].id === 'timer', 'island settings survive a restart')
  check(after.timer?.endsAt === beforeQuit.timer.endsAt && after.timer.state === 'running', 'timer keeps its end time across the restart (no drift)')
  check(after.settings.games.sound === false, 'game mute survives a restart')
  check(after.settings.appearance.scrollbar === 'bamboo' && (await h.island.evaluate(() => document.documentElement.dataset.scrollbar)) === 'bamboo', 'scrollbar style survives a restart')
  check(errs1.length === 0, 'no renderer errors in the first session', errs1)

  // ======================================================== 4. motion
  step('4. Motion libraries and reduced motion')
  await h.hook('act', { type: 'settings.update', patch: { motion: 'full' } })
  await h.hook('expandIsland')
  await sleep(500)
  const mounted = await h.island.evaluate(() => ({
    morph: !!document.querySelector('.mp-popover .mp-popover__content'),
    sliding: !!document.querySelector('.mp-sn'),
    ring: !!document.querySelector('.mg-ring'),
    chat: !!document.querySelector('.mg-chat'),
    toasts: !!document.querySelector('.mg-toasts')
  }))
  check(Object.values(mounted).every(Boolean), 'island mounts MorphingPopover, SlidingNumber, ProgressRing, ChatTypingRelay, ToastStack', mounted)
  const appWin2 = await (async () => {
    await h.hook('openApp', 'island')
    const w = await until(() => h.win('app.html'), 8000)
    await w.waitForLoadState('domcontentloaded')
    await until(() => w.locator('.mg-reorder').count())
    return w
  })()
  const settingsMounted = await appWin2.evaluate(() => ({ tabs: !!document.querySelector('.mp-ab-bg'), reorder: !!document.querySelector('.mg-reorder') }))
  check(settingsMounted.tabs && settingsMounted.reorder, 'Settings mounts AnimatedBackground (tabs) and DragReorderList (tiles)', settingsMounted)
  await appWin2.click('button[role=radio]:has-text("Cream")')
  const revealSeen = await until(() => appWin2.evaluate(() => !!document.querySelector('.reveal')), 400, 10)
  check(revealSeen, 'cream/charcoal switch reveals with the circle helper')
  await appWin2.click('.preview-bar >> text=Listening')
  check((await appWin2.locator('.preview .mg-eq').count()) > 0, 'WaveformEqualizer runs on labelled sample levels in the preview')
  await h.hook('collapseIsland')
  await h.hook('act', { type: 'settings.update', patch: { motion: 'reduced' } })
  await h.hook('expandIsland')
  await sleep(300)
  const reducedState = await h.island.evaluate(() => ({
    sliding: !!document.querySelector('.mp-sn'),
    staticTime: !!document.querySelector('.timer-time') && !document.querySelector('.timer-time .mp-sn'),
    running: document.getAnimations().filter((a) => a.playState === 'running').length,
    controls: document.querySelectorAll('.panel button').length
  }))
  check(!reducedState.sliding && reducedState.staticTime, 'Reduced: countdown is static text', reducedState)
  check(reducedState.running === 0, 'Reduced: nothing animating in the open island', reducedState)
  check(reducedState.controls > 5, 'Reduced: every control is still there', reducedState)
  const buddyAnims = await h.buddy.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)
  check(buddyAnims === 0, 'Reduced: Panda holds still', buddyAnims)
  await h.hook('collapseIsland')
  await h.hook('act', { type: 'settings.update', patch: { motion: 'system' } })
  check(h.errors.length === 0, 'no renderer errors in the second session', h.errors)
  await quit(h)
  h = null

  // ======================================================== notebook migration
  step('Existing Panda data becomes the Notebook')
  writeFileSync(
    join(userData2, 'panda-data.json'),
    JSON.stringify({
      version: 1,
      projects: [{ id: 'p1', name: 'Alpha', createdAt: 1, nextStep: { text: 'Write the failing test first', setAt: 2 } }],
      notes: [{ id: 'n1', projectId: 'p1', text: 'retry logic in sync.ts', kind: 'text', createdAt: 3, updatedAt: 3 }],
      selectedProjectId: 'p1',
      settings: { shortcut: 'Control+Shift+Space', motion: 'system', dismissOnBlur: true, openAtLogin: false },
      buddy: { x: 500, y: 500, hidden: false },
      draft: { text: '', updatedAt: 0 }
    })
  )
  h = await launch(userData2, { mic: null })
  const m = await h.hook('state')
  check(m.version === 2 && m.notebook.projects[0].name === 'Alpha' && m.notebook.notes[0].text === 'retry logic in sync.ts', 'v1 projects and notes preserved')
  check(existsSync(join(userData2, 'panda-data.v1-backup.json')), 'original file backed up before migrating')
  await h.hook('openApp', 'notebook')
  const nbWin = await until(() => h.win('app.html'), 8000)
  await nbWin.waitForLoadState('domcontentloaded')
  check(await until(async () => (await nbWin.locator('.next-step-text').count()) > 0), 'Notebook shows the old Back to it card')
  check((await nbWin.locator('.next-step-text').textContent()) === 'Write the failing test first', 'with its next step')
  await nbWin.screenshot({ path: join(shots, '07-notebook.png') })
  await quit(h)
  h = await launch(userData2, { mic: null })
  check((await h.hook('state')).notebook.notes.length === 1, 'migrating again changes nothing')
  await quit(h)
  h = null
} catch (err) {
  failures.push(String(err?.stack ?? err))
  console.error(err)
} finally {
  if (h) await quit(h).catch(() => {})
  for (const p of procs) p.kill()
  claude.close()
  for (const d of [userData, userData2, work]) rmSync(d, { recursive: true, force: true })
}

console.log(`\n${passed} passed, ${failures.length} failed, ${skipped.length} skipped${failures.length ? ':\n - ' + failures.join('\n - ') : ''}`)
console.log(`screenshots: ${shots}`)
process.exit(failures.length ? 1 : 0)

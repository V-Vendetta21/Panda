// Layout and interaction checks for the mobile app's web bundle, in Chromium and WebKit (the
// engines behind Android's WebView and iOS's WKWebView), at a narrow Android phone, an
// iPhone, an iPad in portrait, landscape and a split-view width.
//
//   npm run build && npx vite preview --port 4320 &
//   node scripts/mobile-web-check.mjs [http://localhost:4320/] [out-dir]
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'

const require = createRequire(import.meta.url)
let pw
try {
  pw = require('playwright')
} catch {
  pw = require('playwright-core')
}
const { chromium, webkit, devices } = pw
const url = process.argv[2] ?? 'http://localhost:4320/'
const out = process.argv[3] ?? 'device-check/web'
mkdirSync(out, { recursive: true })
const results = []
const ok = (c, m, d) => {
  results.push([!!c, m])
  console.log(`${c ? 'PASS' : 'FAIL'}: ${m}${!c && d !== undefined ? `  → ${JSON.stringify(d)}` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// The pill's digits slide (every digit is in the DOM); the ring's label is the readable time.
const pillTime = (p) => p.evaluate(() => document.querySelector('.pill .mg-ring')?.getAttribute('aria-label') ?? document.querySelector('.pill').textContent)

const SIZES = [
  ['android-narrow', { viewport: { width: 320, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, chromium],
  ['pixel-7', devices['Pixel 7'], chromium],
  ['iphone-15', devices['iPhone 15'], webkit],
  ['ipad-portrait', devices['iPad Pro 11'], webkit],
  ['ipad-landscape', devices['iPad Pro 11 landscape'], webkit],
  ['ipad-split', { viewport: { width: 375, height: 1024 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, webkit]
]

let engines = 0
for (const [name, opts, type] of SIZES) {
  let browser
  try {
    browser = await type.launch()
  } catch (e) {
    console.log(`SKIP ${name}: ${type.name()} isn't installed (${e.message.split('\n')[0]})`)
    continue
  }
  engines++
  const ctx = await browser.newContext({ ...opts })
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url)
  await p.waitForSelector('.m-nav')
  await sleep(600)
  await p.screenshot({ path: `${out}/${name}-home.png` })
  const layout = await p.evaluate(() => {
    const nav = document.querySelector('.m-nav').getBoundingClientRect()
    const pill = document.querySelector('.pill').getBoundingClientRect()
    const items = [...document.querySelectorAll('.m-nav-item')].map((b) => b.getBoundingClientRect())
    return { overflow: document.documentElement.scrollWidth - innerWidth, rail: nav.height > nav.width, pillTop: pill.top, pillInside: pill.left >= 0 && pill.right <= innerWidth, minTarget: Math.min(...items.map((r) => Math.min(r.width, r.height))), w: innerWidth }
  })
  ok(layout.overflow <= 0 && layout.pillInside, `${name}: fits without sideways scrolling`, layout)
  ok(layout.rail === layout.w >= 768, `${name}: ${layout.w >= 768 ? 'side rail' : 'bottom tab bar'}`, layout)
  ok(layout.minTarget >= 44, `${name}: tab targets at least 44 pt`, layout.minTarget)
  const labels = await p.evaluate(() => [...document.querySelectorAll('.m-nav-item')].map((b) => b.textContent))
  ok(labels.join() === 'Home,Games,Notebook,Settings', `${name}: tabs are labelled for screen readers`, labels)

  // Island → typed timer → countdown pill with the Progress Ring
  await p.tap('.pill')
  await p.waitForSelector('.panel .composer-input')
  const panel = await p.evaluate(() => {
    const r = document.querySelector('.panel').getBoundingClientRect()
    return { left: r.left, right: r.right, bottom: r.bottom, w: innerWidth, h: innerHeight }
  })
  ok(panel.left >= 0 && panel.right <= panel.w && panel.bottom <= panel.h, `${name}: the open Island fits the screen`, panel)
  await p.fill('.panel .composer-input', 'set a 2 minute timer for tea')
  await p.press('.panel .composer-input', 'Enter')
  await sleep(3800)
  const pill = { t: await pillTime(p), ring: await p.isVisible('.pill .mg-ring') }
  ok(/1:5\d/.test(pill.t) && pill.ring, `${name}: Island folds into a countdown with the Progress Ring`, pill)
  await p.screenshot({ path: `${out}/${name}-countdown.png` })

  if (name === 'pixel-7' || name === 'iphone-15') {
    // Touch Panda: tap nods, stroke pats, pull down picks it up
    const box = await p.locator('.panda-touch').boundingBox()
    await p.tap('.panda-touch')
    ok((await p.getAttribute('.panda-touch', 'data-reaction')) === 'nod', `${name}: tapping Panda makes it nod`)
    await sleep(900)
    const cx = box.x + box.width / 2
    const cy = box.y + 40
    // A real pointer (mouse) so pointer capture and movement deltas are genuine.
    await p.mouse.move(cx, cy)
    await p.mouse.down()
    for (const dx of [22, -2, 22, -2, 22]) await p.mouse.move(cx + dx, cy, { steps: 3 })
    ok((await p.getAttribute('.panda-touch', 'data-reaction')) === 'pat', `${name}: stroking Panda's head is a pat`)
    await p.mouse.up()
    await sleep(1600)
    await p.mouse.move(cx, cy)
    await p.mouse.down()
    await p.mouse.move(cx + 10, cy + 70, { steps: 6 })
    ok((await p.getAttribute('.panda-touch', 'data-reaction')) === 'held', `${name}: pulling Panda down picks it up`)
    await p.mouse.up()
    ok((await p.getAttribute('.panda-touch', 'data-reaction')) === 'drop', `${name}: letting go drops it back on the paper`)

    // The shared draft: typed on Home, visible in the Island
    await p.fill('.home .composer-input', 'half a thought')
    await sleep(500)
    await p.tap('.pill')
    await p.waitForSelector('.panel .composer-input')
    ok((await p.inputValue('.panel .composer-input')) === 'half a thought', `${name}: one draft shared by Home and the Island`)
    await p.tap('.m-scrim', { position: { x: 10, y: (opts.viewport?.height ?? 700) - 10 } }).catch(() => p.click('.panel .icon-btn'))
    await sleep(500)

    // Reload: the timer keeps its deadline
    await p.reload()
    await p.waitForSelector('.pill')
    await sleep(500)
    ok(/^(1:[0-5]\d|0:[1-5]\d) left/.test(await pillTime(p)), `${name}: after a relaunch the countdown carries on`, await pillTime(p))

    // Voice on the web build: no recognizer, a clear recovery message
    await p.locator('.home .btn.talk').scrollIntoViewIfNeeded()
    const talk = await p.locator('.home .btn.talk').boundingBox()
    await p.mouse.move(talk.x + 20, talk.y + 10)
    await p.mouse.down()
    await sleep(600)
    await p.mouse.up()
    await sleep(400)
    const toast = await p.evaluate(() => [...document.querySelectorAll('.mg-toasts__toast')].map((t) => t.textContent).join(' | ') || `none; visibility=${document.visibilityState}; pill=${document.querySelector('.pill')?.textContent}`)
    ok(/isn’t available|Type/i.test(toast), `${name}: without a recognizer, Panda says so and offers typing`, toast)

    // Games: Pawprint opens, a hidden page pauses it
    await p.tap('.m-nav-item:has-text("Games")')
    await p.tap('.game-card:has-text("Pawprint") button')
    await sleep(800)
    ok((await p.locator('.game').count()) > 0, `${name}: Pawprint Pattern opens`)
    await p.screenshot({ path: `${out}/${name}-game.png` })
    await p.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await sleep(300)
    await p.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await sleep(500)
    ok(await p.isVisible('text=Resume'), `${name}: backgrounding pauses the round and offers Resume`)
    // The OS stops Panda in the background: a fresh start comes back to the paused round.
    await p.reload()
    await p.waitForSelector('.m-nav')
    await sleep(800)
    ok((await p.getAttribute('.m-nav-item[aria-current=page]', 'aria-current')) === 'page' && (await p.textContent('.m-nav-item[aria-current=page]')) === 'Games' && (await p.isVisible('text=Resume')), `${name}: after a restart, back on Games with the round offering Resume`)
  }

  for (const t of ['Notebook', 'Settings']) {
    await p.tap(`.m-nav-item:has-text("${t}")`)
    await sleep(400)
    await p.screenshot({ path: `${out}/${name}-${t.toLowerCase()}.png`, fullPage: false })
    ok((await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, `${name}: ${t} fits`)
  }
  ok(errors.length === 0, `${name}: no script errors`, errors)
  await browser.close()
}

// Reduced Motion: system setting
{
  const browser = await chromium.launch()
  const p = await (await browser.newContext({ ...devices['Pixel 7'], reducedMotion: 'reduce' })).newPage()
  await p.goto(url)
  await p.waitForSelector('.m-nav')
  await p.tap('.pill')
  await sleep(300)
  ok(await p.isVisible('.panel .composer-input'), 'Reduced Motion: the Island opens straight away')
  const running = await p.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)
  ok(running === 0, 'Reduced Motion: nothing animating', running)
  await browser.close()
}

ok(engines >= 1, 'at least one browser engine ran')
const failed = results.filter((r) => !r[0])
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`)
process.exit(failed.length ? 1 : 0)

// Interaction checks for the download site in a real browser (Playwright's Chromium).
//
//   npm run build && npx vite preview --port 4317 &   (in site/)
//   node scripts/site-check.mjs [http://localhost:4317/] [out-dir]
//
// Desktop and phone viewports, keyboard, touch, Reduced Motion, anchors, Back, resizing,
// the Layerwake components, the Island demo, and every enabled download link.
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'

const require = createRequire(import.meta.url)
let playwright
try {
  playwright = require('playwright')
} catch {
  playwright = createRequire(new URL('../../package.json', import.meta.url)).call(null, 'playwright')
}
const { chromium, devices } = playwright
const url = process.argv[2] ?? 'http://localhost:4317/'
const out = process.argv[3] ?? 'site-check'
mkdirSync(out, { recursive: true })
const results = []
const ok = (c, m, d) => {
  results.push([!!c, m])
  console.log(`${c ? 'PASS' : 'FAIL'}: ${m}${!c && d !== undefined ? `  → ${JSON.stringify(d)}` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch()

async function page(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...opts })
  const p = await ctx.newPage()
  p.errors = []
  p.on('pageerror', (e) => p.errors.push(e.message))
  p.on('console', (m) => m.type() === 'error' && p.errors.push(m.text()))
  return p
}
const scrollY = (p) => p.evaluate(() => Math.round(scrollY))
const topOf = (p, sel) => p.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top), sel)

// ---------------------------------------------------------------- desktop
{
  const p = await page()
  await p.goto(url)
  await p.waitForLoadState('networkidle')
  const hero = await p.evaluate(() => {
    const b = document.querySelector('.hero-actions .btn.primary').getBoundingClientRect()
    return { bottom: b.bottom, text: document.querySelector('.hero-actions .btn.primary').textContent, h1: document.querySelector('h1').textContent }
  })
  ok(hero.bottom < 900, 'Download Panda is in the first viewport (desktop)', hero)
  ok(await p.evaluate(() => !!document.querySelector('.hero .desktop .panda') && !!document.querySelector('.hero .demo-window')), 'hero shows Panda perched on a window, with the Island')
  ok(await p.evaluate(() => document.documentElement.classList.contains('lenis')), 'Lenis is running (one instance)')

  // header Download from the top
  await p.click('.header-cta')
  await sleep(1600)
  ok((await p.evaluate(() => location.hash)) === '#download', 'header Download sets #download')
  ok(Math.abs((await topOf(p, '#download')) - 68) < 30, 'and scrolls the Download section under the header', await topOf(p, '#download'))
  ok(await p.evaluate(() => document.activeElement?.id === 'download'), 'focus moves to the Download section')

  // Back returns to the top
  await p.goBack()
  await sleep(1600)
  ok((await scrollY(p)) < 60 && (await p.evaluate(() => location.hash)) === '', 'Back returns to the top and drops the hash', await scrollY(p))

  // Midway through the scroll sequence, click Download
  await p.click('.nav-links a[href="#see-panda"]')
  await sleep(1500)
  const storyTop = await p.evaluate(() => document.querySelector('.story').getBoundingClientRect().top + scrollY)
  const storyH = await p.evaluate(() => document.querySelector('.story').offsetHeight)
  const states = []
  for (const f of [0.05, 0.2, 0.35, 0.6, 0.9]) {
    await p.mouse.wheel(0, 0)
    await p.evaluate((y) => scrollTo(0, y), Math.round(storyTop + (storyH - 900) * f))
    await sleep(900)
    states.push(await p.evaluate(() => ({ step: document.querySelector('.story-steps li[data-active] h3')?.textContent, pose: document.querySelector('.story .panda')?.dataset.pose })))
    await p.screenshot({ path: `${out}/story-${Math.round(f * 100)}.png` })
  }
  ok(states[0].pose === 'falling' && states[2].pose === 'perched', 'scrolling drops Panda onto the window, then it settles', states.map((s) => s.pose))
  ok(new Set(states.map((s) => s.step)).size >= 4, 'the sequence walks through all four steps', states.map((s) => s.step))
  await p.click('.header-cta')
  await sleep(1600)
  ok(Math.abs((await topOf(p, '#download')) - 68) < 30, 'clicking Download midway through the sequence lands on Download')

  // Resize mid-page keeps working
  await p.setViewportSize({ width: 900, height: 800 })
  await sleep(500)
  await p.click('.header-cta')
  await sleep(1500)
  ok(Math.abs((await topOf(p, '#download')) - 68) < 30, 'after a resize, Download still lands correctly')
  await p.setViewportSize({ width: 1440, height: 900 })

  // Keyboard: tabs
  await p.focus('.os-tabs [role=tab][aria-selected=true]')
  const first = await p.evaluate(() => document.activeElement.textContent)
  await p.keyboard.press('ArrowRight')
  const second = await p.evaluate(() => ({ t: document.activeElement.textContent, sel: document.activeElement.getAttribute('aria-selected') }))
  ok(second.t !== first && second.sel === 'true', 'Arrow keys move between the OS tabs (roving focus, selection follows)', { first, second })
  await p.keyboard.press('Home')
  ok((await p.evaluate(() => document.activeElement.textContent)).startsWith('Windows'), 'Home goes to Windows')
  await p.keyboard.press('End')
  ok((await p.evaluate(() => document.activeElement.textContent)).startsWith('Linux'), 'End goes to Linux')
  ok((await p.locator('.os-tabs [role=tabpanel]:not([hidden])').count()) === 1, 'exactly one tab panel is shown')

  // Every platform shows either a download or a clear status, never a dead link
  for (const name of ['Windows', 'macOS', 'Linux']) {
    await p.click(`.os-tabs [role=tab]:has-text("${name}")`)
    const panel = await p.evaluate(() => {
      const el = document.querySelector('.os-tabs [role=tabpanel]:not([hidden])')
      return {
        downloads: [...el.querySelectorAll('a.btn.primary')].map((a) => a.href),
        status: el.querySelector('.build-card.status h4')?.textContent ?? null,
        archChoice: !!el.querySelector('.arch-choice')
      }
    })
    ok(panel.downloads.length > 0 || !!panel.status, `${name}: a verified download or a status`, panel)
    ok(panel.downloads.every((h) => h.startsWith('https://github.com/V-Vendetta21/Panda/releases/download/')), `${name}: downloads point at the GitHub release`, panel.downloads)
    if (name === 'macOS' && panel.archChoice) {
      await p.click('.arch-choice label:has-text("Intel")')
      const intel = await p.evaluate(() => document.querySelector('.os-tabs [role=tabpanel]:not([hidden]) a.btn.primary')?.href)
      await p.click('.arch-choice label:has-text("Apple Silicon")')
      const arm = await p.evaluate(() => document.querySelector('.os-tabs [role=tabpanel]:not([hidden]) a.btn.primary')?.href)
      ok(/x64/.test(intel) && /arm64/.test(arm), 'Mac architecture choice switches the download', { intel, arm })
    }
    await p.screenshot({ path: `${out}/download-${name}.png` })
  }

  // Spring Accordion and Expandable Card
  const acc = p.locator('.mg-accordion__button', { hasText: 'Windows' })
  await acc.click()
  await sleep(600)
  ok((await acc.getAttribute('aria-expanded')) === 'true', 'Requirements accordion opens (Spring Accordion)')
  const card = p.locator('.mg-expand__toggle', { hasText: 'Three small games' })
  await card.focus()
  await p.keyboard.press('Enter')
  await sleep(500)
  ok((await card.getAttribute('aria-expanded')) === 'true' && (await p.locator('.mg-expand[data-open=true] img[alt*="Bamboo Bluff"]').count()) >= 1, 'Expandable Card opens by keyboard and shows the real Bamboo Bluff screenshot')
  // the cards sit in a nested panel; the page still scrolls normally around them
  await p.mouse.wheel(0, 400)
  await sleep(400)

  // Island demo with the Progress Ring
  await p.click('.demo-pill')
  await sleep(500)
  await p.click('.demo-actions button:has-text("1 min")')
  await sleep(2200)
  const demo = await p.evaluate(() => ({ pill: document.querySelector('.demo-pill')?.textContent, ring: !!document.querySelector('.demo-pill .mg-ring'), now: document.querySelector('.demo-pill .mg-ring')?.getAttribute('aria-valuenow') }))
  ok(/0:5\d/.test(demo.pill) && demo.ring, 'Island demo: a timer folds into a countdown pill with the Progress Ring', demo)

  // Mobile area: nav link, both platform cards, honest status, no unverified install links
  await p.click('.nav-links a[href="#mobile"]')
  await sleep(1600)
  ok((await p.evaluate(() => location.hash)) === '#mobile' && Math.abs((await topOf(p, '#mobile')) - 68) < 30, 'Mobile nav link lands on the Mobile section', await topOf(p, '#mobile'))
  const mob = await p.evaluate(() => [...document.querySelectorAll('.mobile-card')].map((c) => ({
    title: c.querySelector('h3')?.textContent?.trim(),
    status: c.querySelector('.status-pill')?.textContent,
    os: c.querySelector('header p')?.textContent,
    links: [...c.querySelectorAll('a.btn')].map((a) => a.href)
  })))
  ok(mob.length === 2 && mob[0].title === 'Android' && mob[1].title === 'iPhone & iPad', 'Android and iPhone & iPad cards', mob)
  ok(mob.every((m) => /Android \d|iOS \d/.test(m.os ?? '')), 'each card names its supported OS versions', mob.map((m) => m.os))
  ok(mob.every((m) => m.links.length > 0 || /In development|Private beta/.test(m.status ?? '')), 'each card shows a verified install link or a plain status', mob)
  ok(mob.every((m) => m.links.every((h) => /^https:\/\/(play\.google\.com|apps\.apple\.com|testflight\.apple\.com|github\.com\/V-Vendetta21\/Panda\/releases\/download\/)/.test(h))), 'mobile install links only go to stores, TestFlight or the GitHub release', mob.flatMap((m) => m.links))
  ok((await p.locator('#mobile .phone img').count()) >= 2, 'phone preview made of real app screenshots')
  ok((await p.locator('.os-tabs [role=tab]:has-text("macOS")').count()) === 1 && (await p.locator('#mobile >> text=macOS').count()) === 0, 'macOS stays in the desktop downloads')
  await p.screenshot({ path: `${out}/mobile-section.png` })

  // Release notes links
  const links = await p.evaluate(() => [...document.querySelectorAll('.notes-links a')].map((a) => a.href))
  ok(links.some((h) => h.includes('/issues')) && links.some((h) => h === 'https://github.com/V-Vendetta21/Panda'), 'release notes link to source and issues', links)
  ok(p.errors.length === 0, 'no console errors (desktop)', p.errors)
  await p.close()
}

// ---------------------------------------------------------------- direct link + phone
{
  const p = await page({ ...devices['iPhone 13'] })
  await p.goto(url + '#download')
  await sleep(1500)
  ok(Math.abs((await topOf(p, '#download')) - 68) < 40, 'opening /#download lands on Download (phone)', await topOf(p, '#download'))
  await p.goto(url)
  await sleep(800)
  const b = await p.evaluate(() => ({ bottom: document.querySelector('.hero-actions .btn.primary').getBoundingClientRect().bottom, h: innerHeight }))
  ok(b.bottom < b.h, 'Download Panda is in the first viewport (phone)', b)
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal scrolling on a phone')
  const cta = await p.evaluate(() => {
    const a = document.querySelector('.hero-actions .mobile-cta')
    return a ? { text: a.textContent, bottom: a.getBoundingClientRect().bottom, h: innerHeight } : null
  })
  ok(cta && /iPhone & iPad/.test(cta.text) && cta.bottom < cta.h * 1.15, 'on a phone, a Mobile link sits right by the primary download', cta)
  await p.tap('.hero-actions .mobile-cta')
  await sleep(1500)
  ok(Math.abs((await topOf(p, '#mobile')) - 68) < 40, 'and it lands on the Mobile section', await topOf(p, '#mobile'))
  ok((await p.locator('.mobile-card').count()) === 2, 'both platform cards on a phone')
  await p.screenshot({ path: `${out}/phone-mobile.png` })
  await p.goto(url)
  await sleep(600)
  // touch scroll
  const before = await scrollY(p)
  // A finger swipe (raw touch events): native touch scrolling, Lenis leaves touch alone.
  const cdp = await p.context().newCDPSession(p)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 180, y: 600 }] })
  for (let y = 590; y > 200; y -= 30) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 180, y }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(600)
  ok((await scrollY(p)) > before + 200, 'touch swipe scrolls the page', await scrollY(p))
  await p.screenshot({ path: `${out}/phone.png` })
  ok(p.errors.length === 0, 'no console errors (phone)', p.errors)
  await p.close()
}

// ---------------------------------------------------------------- reduced motion
{
  const p = await page({ reducedMotion: 'reduce' })
  await p.goto(url)
  await sleep(800)
  ok(!(await p.evaluate(() => document.documentElement.classList.contains('lenis'))), 'Reduced Motion: native scrolling (no Lenis)')
  ok((await p.locator('.story-static .story-card').count()) === 4 && (await p.locator('.story-sticky').count()) === 0, 'Reduced Motion: the sequence is four static cards')
  await p.click('.header-cta')
  await sleep(300)
  ok(Math.abs((await topOf(p, '#download')) - 68) < 30, 'Reduced Motion: Download jumps straight there')
  const phones = await p.evaluate(() => document.querySelectorAll('#mobile .phone-pair img').length)
  ok(phones === 2, 'Reduced Motion: the phone preview is two still screenshots (pill, then countdown)', phones)
  const running = await p.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)
  ok(running === 0, 'Reduced Motion: nothing animating', running)
  await p.close()
}

await browser.close()
const failed = results.filter((r) => !r[0])
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`)
process.exit(failed.length ? 1 : 0)

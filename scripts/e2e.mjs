// End-to-end check of the real app, driven through Playwright's Electron support.
//
//   npm run build && npm run test:e2e
//
// On Linux CI, run under a virtual display:  xvfb-run -a -s "-screen 0 1440x900x24" npm run test:e2e
// If `xdotool` is installed (Linux/X11), the real global shortcut and real mouse drags are used;
// otherwise the same code paths are triggered through test hooks.
// Screenshots go to $PANDA_E2E_SHOTS (or .e2e/shots).

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const require = createRequire(import.meta.url)
let playwright
try {
  playwright = require('playwright')
} catch {
  console.error('The E2E check needs Playwright:  npm i -D playwright   (no browser download is needed)')
  process.exit(2)
}

const root = resolve(import.meta.dirname, '..')
const electronPath = require('electron')
const shots = process.env.PANDA_E2E_SHOTS ?? join(root, '.e2e', 'shots')
mkdirSync(shots, { recursive: true })
const isLinux = process.platform === 'linux'
const hasXdo = isLinux && spawnSync('xdotool', ['version']).status === 0
const extraArgs = isLinux && process.getuid?.() === 0 ? ['--no-sandbox'] : []

let passed = 0
const failures = []
function check(cond, msg, detail) {
  if (cond) {
    passed++
    console.log(`  ✓ ${msg}`)
  } else {
    failures.push(msg)
    console.log(`  ✗ ${msg}${detail !== undefined ? `  → ${JSON.stringify(detail)}` : ''}`)
  }
}
const step = (name) => console.log(`\n${name}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 3000) {
  const end = Date.now() + ms
  let v
  while (Date.now() < end) {
    v = await fn()
    if (v) return v
    await sleep(50)
  }
  return v
}
const xdo = (...args) => spawnSync('xdotool', args.map(String))

async function launch(userData) {
  const app = await playwright._electron.launch({
    executablePath: electronPath,
    args: [root, ...extraArgs],
    cwd: root,
    env: { ...process.env, PANDA_E2E: '1', PANDA_USER_DATA: userData, ELECTRON_RENDERER_URL: '' }
  })
  app.process().stderr?.on('data', (d) => {
    const s = String(d)
    if (/\[panda\]|Error:|TypeError/.test(s) && !/dbus|Fontconfig/i.test(s)) process.stderr.write(`    [main] ${s}`)
  })
  const byUrl = (part) => app.windows().find((w) => w.url().includes(part))
  await until(() => byUrl('buddy.html') && byUrl('panel.html'), 10000)
  const buddy = byUrl('buddy.html')
  const panel = byUrl('panel.html')
  await panel.waitForLoadState('domcontentloaded')
  await buddy.waitForLoadState('domcontentloaded')
  await until(() => panel.evaluate(() => !!document.querySelector('.card:not(.loading)')))
  const hook = (name, ...args) => app.evaluate((_e, [n, a]) => globalThis.__panda[n](...a), [name, args])
  return { app, buddy, panel, hook }
}

async function summon(h) {
  if (hasXdo) xdo('key', 'ctrl+shift+space')
  else await h.hook('onShortcut')
  return until(() => h.hook('panelVisible'))
}

async function projectName(panel) {
  return panel.locator('.project-name').textContent()
}

async function createProject(panel, name) {
  await panel.click('.project-trigger')
  await panel.click('text=+ New project')
  await panel.fill('#project-name', name)
  await panel.keyboard.press('Enter')
  await until(async () => (await projectName(panel)) === name)
}

async function saveWithKeyboard(panel, text) {
  await panel.focus('.capture-input')
  await panel.keyboard.insertText(text)
  await panel.keyboard.press('Control+Enter')
  return until(async () => (await panel.inputValue('.capture-input')) === '' && (await panel.locator('.saved').count()) > 0)
}

function notesOf(state, name) {
  const p = state.projects.find((x) => x.name === name)
  return state.notes.filter((n) => n.projectId === p.id)
}

const userData = mkdtempSync(join(tmpdir(), 'panda-e2e-'))
const userDataB = mkdtempSync(join(tmpdir(), 'panda-e2e-b-'))
let a, b

try {
  console.log(`Panda E2E (xdotool: ${hasXdo ? 'yes, real input' : 'no, using hooks'})`)
  a = await launch(userData)

  step('Launch')
  const wa = (await a.hook('workAreas'))[0]
  const bb0 = await a.hook('buddyBounds')
  check(await until(() => a.hook('buddyVisible')), 'buddy is visible at launch')
  check(
    bb0.x + bb0.width <= wa.x + wa.width && bb0.y + bb0.height <= wa.y + wa.height && bb0.x > wa.width / 2,
    'buddy starts bottom-right inside the work area',
    bb0
  )
  check((await a.hook('shortcut')).registered, 'Ctrl+Shift+Space registered')
  check(!(await a.hook('panelVisible')), 'panel starts hidden')

  step('Mascot art')
  const art = await a.buddy.evaluate(async () => {
    const img = document.querySelector('.sprite')
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    const x = c.getContext('2d')
    x.drawImage(img, 0, 0)
    const at = (fx, fy) => x.getImageData(Math.floor(fx * c.width), Math.floor(fy * c.height), 1, 1).data
    return {
      src: img.getAttribute('src'),
      corner: at(0.01, 0.99)[3],
      faceCentre: Array.from(at(0.5, 0.75)),
      w: c.width,
      h: c.height
    }
  })
  check(art.corner === 0, 'transparent outside the silhouette', art.corner)
  check(art.faceCentre[3] === 255 && art.faceCentre[0] > 240, 'cream face fully opaque', art.faceCentre)
  check(art.w === 512 && art.h === 444, 'sprite is the trimmed supplied drawing (512×444)', [art.w, art.h])

  step('Summon with the shortcut')
  check(await summon(a), 'shortcut opens the panel')
  check(
    await until(() => a.panel.evaluate(() => document.activeElement?.classList.contains('capture-input'))),
    'focus lands in the note box'
  )
  const pb = await a.hook('panelBounds')
  check(
    pb.x >= wa.x && pb.y >= wa.y && pb.x + pb.width <= wa.x + wa.width && pb.y + pb.height <= wa.y + wa.height,
    'panel is inside the work area',
    pb
  )
  check(pb.x + pb.width <= bb0.x, 'panel sits beside the buddy, not over it', { pb, bb0 })
  check(pb.width >= 360 && pb.width <= 420, 'panel is 360–420 px wide', pb.width)
  await a.panel.screenshot({ path: join(shots, '01-empty-inbox.png'), omitBackground: true })

  step('Projects: create, switch')
  await createProject(a.panel, 'Alpha')
  check((await projectName(a.panel)) === 'Alpha', 'created Alpha (and it is selected)')
  check(
    await until(() => a.panel.evaluate(() => document.activeElement?.classList.contains('capture-input'))),
    'focus returns to the note box after creating a project'
  )
  await createProject(a.panel, 'Beta')
  check((await projectName(a.panel)) === 'Beta', 'created Beta')
  check((await a.panel.locator('.empty').count()) === 1, 'a brand-new project shows where the first thought goes')
  // switch to Alpha with the keyboard only
  await a.panel.focus('.project-trigger')
  await a.panel.keyboard.press('ArrowDown')
  await until(() => a.panel.evaluate(() => document.activeElement?.getAttribute('role') === 'option'))
  await a.panel.keyboard.press('ArrowUp') // Beta -> Alpha
  await a.panel.keyboard.press('Enter')
  check(await until(async () => (await projectName(a.panel)) === 'Alpha'), 'switched to Alpha with arrows + Enter')

  step('Save a note and a code snippet with the shortcut')
  check(await saveWithKeyboard(a.panel, 'Check the retry logic in sync.ts'), 'Ctrl+Enter saves')
  check((await a.panel.locator('.saved').textContent()).includes('Saved to Alpha'), 'confirmation names the project')
  check((await a.panel.inputValue('.capture-input')) === '', 'box clears after saving')
  const nodSeen = await until(() => a.buddy.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running').length > 0), 400)
  check(nodSeen, 'buddy nods on save')

  await a.panel.keyboard.press('Escape')
  check(await until(async () => !(await a.hook('panelVisible'))), 'Esc closes the panel')
  check(await summon(a), 'shortcut re-opens it')
  const code = 'export async function retry(fn, n = 3) {\n\tfor (let i = 0; i < n; i++) {\n    try {\n      return await fn()\n    } catch (e) {\n      if (i === n - 1) throw e\n    }\n  }\n}'
  await a.app.evaluate(({ clipboard }, t) => clipboard.writeText(t), code)
  await a.panel.focus('.capture-input')
  await a.panel.keyboard.press('Control+V')
  check((await a.panel.inputValue('.capture-input')) === code, 'pasted code is preserved exactly in the box')
  await a.panel.keyboard.press('Control+Enter')
  await until(() => a.panel.locator('.saved').count())
  let st = await a.hook('state')
  const savedCode = notesOf(st, 'Alpha').find((n) => n.kind === 'code')
  check(savedCode?.text === code, 'code snippet saved byte-for-byte (tabs, indentation, newlines)')
  check((await a.panel.locator('pre.note-text.code').count()) === 1, 'code shows as monospace')

  step('Entries stay with their project')
  await a.panel.click('.project-trigger')
  await a.panel.click('[role=option]:has-text("Beta")')
  await until(async () => (await projectName(a.panel)) === 'Beta')
  check((await a.panel.locator('.notes.compact li').count()) === 0, 'Beta shows none of Alpha’s notes')
  await saveWithKeyboard(a.panel, 'Ask Dana about the API rate limits https://example.com/docs/limits.')
  st = await a.hook('state')
  check(notesOf(st, 'Alpha').length === 2 && notesOf(st, 'Beta').length === 1, 'Alpha has 2, Beta has 1')
  check((await a.panel.locator('text=Open example.com').count()) === 1, 'links get an explicit Open button')
  check(
    (await a.panel.evaluate(() => window.panda.openExternal('file:///etc/passwd'))) === false,
    'non-web links are refused by main'
  )

  step('Next steps')
  await a.panel.click('.notes.compact li >> text=Make next step')
  check(
    await until(async () => (await a.panel.locator('.next-step-text').textContent())?.startsWith('Ask Dana')),
    'Beta: promoted a note to the next step'
  )
  await a.panel.click('.project-trigger')
  await a.panel.click('[role=option]:has-text("Alpha")')
  await until(async () => (await projectName(a.panel)) === 'Alpha')
  await a.panel.fill('.capture-input', 'Write the failing test for retry() first')
  await a.panel.click('button:has-text("Set next step")')
  check(
    await until(async () => (await a.panel.locator('.next-step-text').textContent()) === 'Write the failing test for retry() first'),
    'Alpha: set the next step from the box'
  )
  for (const t of ['Third note', 'Fourth note']) await saveWithKeyboard(a.panel, t)
  check((await a.panel.locator('.notes.compact li').count()) === 3, 'Back to it shows at most three recent notes')
  await a.panel.screenshot({ path: join(shots, '02-back-to-it.png'), omitBackground: true })

  step('Full list: search, edit, delete')
  await a.panel.click('button:has-text("All notes (4)")')
  await until(() => a.panel.locator('.notes-view').count())
  await a.panel.fill('input[type=search]', 'retry')
  check((await a.panel.locator('.notes-view .note').count()) === 2, 'search filters notes', await a.panel.locator('.notes-view .note').count())
  await a.panel.keyboard.press('Escape')
  check((await a.panel.inputValue('input[type=search]')) === '' && (await a.hook('panelVisible')), 'Esc clears search first, panel stays')
  const third = a.panel.locator('.notes-view .note', { hasText: 'Third note' })
  await third.locator('text=Edit').click()
  await a.panel.fill('.notes-view .note-edit', 'Third note, edited')
  await a.panel.keyboard.press('Control+Enter')
  check(await until(() => a.panel.locator('.notes-view .note', { hasText: 'Third note, edited' }).count()), 'edited a note')
  await a.panel.screenshot({ path: join(shots, '03-all-notes.png'), omitBackground: true })
  await a.panel.locator('.notes-view .note', { hasText: 'Fourth note' }).locator('text=Delete').click()
  await a.panel.click('.confirm button.danger')
  check(await until(async () => notesOf(await a.hook('state'), 'Alpha').length === 3), 'deleted a note (after confirming)')
  await a.panel.click('text=← Back to it')

  step('Draft survives an accidental dismiss')
  await a.panel.focus('.capture-input')
  await a.panel.keyboard.insertText('half a thought about\nthe cache')
  await a.panel.keyboard.press('Escape')
  await until(async () => !(await a.hook('panelVisible')))
  await sleep(450) // let the debounced draft save land
  await summon(a)
  check(
    await until(() => a.panel.evaluate(() => document.activeElement?.classList.contains('capture-input'))),
    'focus is back in the box'
  )
  check((await a.panel.inputValue('.capture-input')) === 'half a thought about\nthe cache', 'draft is still there')
  check((await a.hook('state')).draft.text === 'half a thought about\nthe cache', 'draft is also on disk')

  step('Keyboard navigation')
  await a.panel.keyboard.press('Tab')
  check((await a.panel.evaluate(() => document.activeElement?.textContent)) === 'Save note', 'Tab → Save note')
  await a.panel.keyboard.press('Tab')
  check((await a.panel.evaluate(() => document.activeElement?.textContent)) === 'Set next step', 'Tab → Set next step')
  await a.panel.focus('.project-trigger')
  await a.panel.keyboard.press('ArrowDown')
  await until(() => a.panel.evaluate(() => document.activeElement?.getAttribute('role') === 'option'))
  await a.panel.keyboard.press('Escape')
  check(
    (await a.panel.locator('[role=listbox]').count()) === 0 && (await a.hook('panelVisible')),
    'Esc closes the project menu but not the panel'
  )
  check(
    await until(() => a.panel.evaluate(() => document.activeElement?.className === 'project-trigger')),
    'focus returns to the project button'
  )

  step('Failed save keeps the draft and offers Retry')
  mkdirSync(join(userData, 'panda-data.json.tmp'))
  await a.panel.fill('.capture-input', 'this must survive a disk error')
  await a.panel.keyboard.press('Control+Enter')
  const errShown = await until(() => a.panel.locator('.status-line .error').count())
  if (!errShown) console.log('    debug:', await a.panel.evaluate(() => ({ active: document.activeElement?.outerHTML.slice(0, 80), status: document.querySelector('.status-line')?.innerHTML, view: document.querySelector('.card')?.className })))
  check(errShown, 'error is shown')
  check((await a.panel.inputValue('.capture-input')) === 'this must survive a disk error', 'text is kept')
  await a.panel.screenshot({ path: join(shots, '04-save-failed.png'), omitBackground: true })
  rmSync(join(userData, 'panda-data.json.tmp'), { recursive: true })
  await a.panel.click('button:has-text("Retry")')
  check(await until(() => a.panel.locator('.saved').count()), 'Retry saves once the disk is back')
  check(notesOf(await a.hook('state'), 'Alpha').some((n) => n.text === 'this must survive a disk error'), 'note landed')

  step('Reduced motion')
  await a.panel.click('[aria-label=Settings]')
  await a.panel.click('label:has-text("Full motion")')
  await a.panel.click('text=← Back')
  await saveWithKeyboard(a.panel, 'motion on')
  check(await until(() => a.buddy.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running').length > 0), 400), 'full motion: buddy animates')
  await a.panel.click('[aria-label=Settings]')
  await a.panel.click('label:has-text("Reduce motion")')
  check((await a.hook('state')).settings.motion === 'reduce', 'setting saved')
  await a.panel.screenshot({ path: join(shots, '05-settings.png'), omitBackground: true })
  await a.panel.click('text=← Back')
  await sleep(400)
  await saveWithKeyboard(a.panel, 'motion off')
  await sleep(60)
  check((await a.buddy.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running').length)) === 0, 'reduced motion: no nod, no blink')
  check(
    (await a.panel.evaluate(() => getComputedStyle(document.querySelector('.card')).animationName)) === 'none',
    'reduced motion: panel does not slide in'
  )
  await a.panel.click('[aria-label=Settings]')
  await a.panel.click('label:has-text("Match my system setting")')
  await a.panel.click('text=← Back')

  step('Buddy: click, hit area, drag, recovery')
  await a.panel.keyboard.press('Escape')
  await until(async () => !(await a.hook('panelVisible')))
  if (hasXdo) {
    let bb = await a.hook('buddyBounds')
    xdo('mousemove', bb.x + 3, bb.y + 3)
    await sleep(100)
    xdo('click', '1')
    await sleep(400)
    check(!(await a.hook('panelVisible')), 'clicking transparent space around the panda does nothing')
    xdo('mousemove', bb.x + 58, bb.y + 70)
    await sleep(100)
    xdo('click', '1')
    check(await until(() => a.hook('panelVisible')), 'clicking the panda opens the panel')
    xdo('click', '1')
    check(await until(async () => !(await a.hook('panelVisible'))), 'clicking it again tucks the panel away')

    // real drag
    xdo('mousemove', bb.x + 58, bb.y + 70)
    xdo('mousedown', '1')
    for (let i = 1; i <= 12; i++) {
      xdo('mousemove', Math.round(bb.x + 58 - i * 70), Math.round(bb.y + 70 - i * 40))
      await sleep(25)
    }
    xdo('mouseup', '1')
    await sleep(500)
    const moved = await a.hook('buddyBounds')
    check(Math.abs(moved.x - (bb.x - 840)) <= 4 && Math.abs(moved.y - (bb.y - 480)) <= 4, 'drag moves the buddy', { bb, moved })
    check(!(await a.hook('panelVisible')), 'a drag is not a click')
    const saved = (await a.hook('state')).buddy
    check(saved && saved.x === moved.x && saved.y === moved.y, 'new position saved', saved)
    // drag it half off-screen; it should snap back inside
    bb = moved
    xdo('mousemove', bb.x + 58, bb.y + 70)
    xdo('mousedown', '1')
    for (let i = 1; i <= 10; i++) {
      xdo('mousemove', bb.x + 58 - i * 60, bb.y + 70)
      await sleep(20)
    }
    xdo('mousemove', 2, bb.y + 70)
    await sleep(30)
    xdo('mouseup', '1')
    await sleep(500)
    const edge = await a.hook('buddyBounds')
    check(edge.x >= wa.x, 'dropping it off the edge pulls it back on screen', edge)
    await a.hook('showPanel', 'home', true)
    const pr = await a.hook('panelBounds')
    check(pr.x >= edge.x + edge.width, 'with the buddy on the left, the panel opens to its right', { pr, edge })
    await a.hook('hidePanel')
  } else {
    console.log('  – real click/drag skipped (no xdotool); covered by geometry unit tests')
  }
  // simulate the buddy's monitor disappearing
  await a.hook('setBuddyBounds', { x: 5000, y: 4000, width: 116, height: 108 })
  await a.hook('ensureBuddyVisible')
  const rescued = await a.hook('buddyBounds')
  check(rescued.x + rescued.width <= wa.width && rescued.y + rescued.height <= wa.height, 'buddy stranded off-screen is brought back', rescued)
  if (hasXdo) {
    // put it somewhere recognisable for the restart check
    await a.hook('setBuddyBounds', { x: 700, y: 400, width: 116, height: 108 })
    await a.hook('ensureBuddyVisible')
    const p = await a.hook('buddyBounds')
    xdo('mousemove', p.x + 58, p.y + 70)
    xdo('mousedown', '1')
    xdo('mousemove', p.x + 58 + 10, p.y + 70 + 10)
    await sleep(30)
    xdo('mousemove', p.x + 58 + 20, p.y + 70 + 20)
    await sleep(30)
    xdo('mouseup', '1')
    await sleep(400)
  } else {
    await a.hook('setBuddyBounds', { x: 720, y: 420, width: 116, height: 108 })
  }

  step('Tray menu')
  const labels = await a.hook('menuLabels')
  for (const l of ['Open Panda', 'Hide buddy', 'Settings', 'Quit']) check(labels.includes(l), `tray has “${l}”`)
  await a.hook('clickMenu', 'Hide buddy')
  check(await until(async () => !(await a.hook('buddyVisible'))), 'Hide buddy hides it')
  check((await a.hook('menuLabels')).includes('Show buddy'), 'menu now offers Show buddy')
  await a.hook('clickMenu', 'Open Panda')
  check(await until(() => a.hook('panelVisible')), 'Open Panda works while the buddy is hidden')
  const ph = await a.hook('panelBounds')
  check(ph.x + ph.width <= wa.width && ph.y + ph.height <= wa.height, 'panel stays on screen with no buddy', ph)
  await a.hook('hidePanel')
  await a.hook('clickMenu', 'Show buddy')
  check(await until(() => a.hook('buddyVisible')), 'Show buddy restores it')

  step('Quit and reopen')
  const before = await a.hook('state')
  const buddyBefore = await a.hook('buddyBounds')
  const closed = a.app.waitForEvent('close')
  await a.app.evaluate(() => setTimeout(() => globalThis.__panda.clickMenu('Quit'), 50))
  await closed
  a = await launch(userData)
  const after = await a.hook('state')
  check(JSON.stringify(after.projects) === JSON.stringify(before.projects), 'projects and next steps restored')
  check(JSON.stringify(after.notes) === JSON.stringify(before.notes), 'notes restored')
  check(after.selectedProjectId === before.selectedProjectId, 'selected project restored')
  const nsAlpha = after.projects.find((p) => p.name === 'Alpha').nextStep?.text
  const nsBeta = after.projects.find((p) => p.name === 'Beta').nextStep?.text
  check(nsAlpha === 'Write the failing test for retry() first' && nsBeta?.startsWith('Ask Dana'), 'one next step per project', [nsAlpha, nsBeta])
  const buddyAfter = await a.hook('buddyBounds')
  check(buddyAfter.x === buddyBefore.x && buddyAfter.y === buddyBefore.y, 'buddy position restored', { buddyBefore, buddyAfter })
  await summon(a)
  check((await projectName(a.panel)) === 'Alpha', 'reopens on the last project')
  check((await a.panel.locator('.next-step-text').textContent()) === nsAlpha, 'Back to it shows the next step')

  step('Shortcut already taken')
  b = await launch(userDataB)
  const sb = await b.hook('shortcut')
  check(!sb.registered && /already used/.test(sb.problem ?? ''), 'second app sees the conflict', sb)
  check((await b.hook('menuLabels')).some((l) => l.startsWith('Shortcut unavailable')), 'tray offers a fix')
  await b.hook('showPanel', 'home', true)
  check(await until(() => b.panel.locator('.banner').count()), 'panel shows the problem with a way out')
  await b.panel.screenshot({ path: join(shots, '06-shortcut-taken.png'), omitBackground: true })
  await b.panel.click('.banner >> text=Choose another')
  await b.panel.click('button:has-text("Change shortcut")')
  await b.panel.keyboard.press('Control+Alt+KeyP')
  check(await until(async () => (await b.hook('shortcut')).registered), 'recorded Ctrl+Alt+P and it registered')
  check((await b.hook('state')).settings.shortcut === 'Control+Alt+P', 'new shortcut saved')
  await b.hook('hidePanel')
  if (hasXdo) {
    xdo('key', 'ctrl+alt+p')
    check(await until(() => b.hook('panelVisible')), 'the new shortcut opens the panel')
  }
} catch (err) {
  failures.push(String(err?.stack ?? err))
  console.error(err)
} finally {
  for (const h of [a, b]) {
    try {
      await h?.hook('quit')
    } catch {}
    try {
      await h?.app.close()
    } catch {}
  }
  for (const d of [userData, userDataB]) if (existsSync(d)) rmSync(d, { recursive: true, force: true })
}

console.log(`\n${passed} passed, ${failures.length} failed${failures.length ? ':\n - ' + failures.join('\n - ') : ''}`)
console.log(`screenshots: ${shots}`)
process.exit(failures.length ? 1 : 0)

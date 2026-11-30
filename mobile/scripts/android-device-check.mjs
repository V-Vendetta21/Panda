// Drives the installed Panda debug build on an Android emulator (or a USB device) through
// its real WebView, the way a person would: first launch, a typed timer from the Island,
// background and relaunch, the timer finishing while away, a paused game round, denied
// microphone, offline. Screenshots and logs go to the output folder.
//
//   adb install -r app-debug.apk && node scripts/android-device-check.mjs [out-dir]
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { _android as android } from 'playwright-core'

const PKG = 'app.panda.mobile'
const out = process.argv[2] ?? 'device-check/android'
mkdirSync(out, { recursive: true })
const results = []
const ok = (c, m, d) => {
  results.push([!!c, m])
  console.log(`${c ? 'PASS' : 'FAIL'}: ${m}${!c && d !== undefined ? `  → ${JSON.stringify(d)}` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8' })
const shell = (cmd) => adb('shell', cmd)

const [device] = await android.devices()
if (!device) throw new Error('no Android device or emulator')
console.log('device:', device.model(), device.serial())
// Panda's notifications showing now: active entries are NotificationRecords (the archive of
// removed ones prints differently). The raw dump is saved next to the screenshots.
let dumps = 0
const activeNotifications = () => {
  const all = shell('dumpsys notification --noredact')
  writeFileSync(`${out}/dumpsys-notification-${++dumps}.txt`, all)
  return all.split('NotificationRecord(').slice(1).filter((b) => b.includes(`pkg=${PKG}`)).join('\n')
}
const until = async (check, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) if (await check()) return true
  return !!(await check())
}
// The pill's digits slide (every digit is in the DOM); the ring's label is the readable time.
const pillTime = (p) => p.evaluate(() => document.querySelector('.pill .mg-ring')?.getAttribute('aria-label') ?? document.querySelector('.pill').textContent)
const shot = async (name) => writeFileSync(`${out}/${name}.png`, await device.screenshot())
const launch = () => shell(`am start -W -n ${PKG}/.MainActivity`)
const home = () => shell('input keyevent KEYCODE_HOME')
// The WebView of the app's current process (after a force stop, an old one may linger).
async function page() {
  let wv
  for (let i = 0; i < 60 && !wv; i++) {
    const pid = Number(shell(`pidof ${PKG} || true`).trim().split(/\s+/)[0])
    wv = pid ? device.webViews().find((w) => w.pkg() === PKG && w.pid() === pid) : undefined
    if (!wv) await sleep(500)
  }
  if (!wv) throw new Error('Panda’s WebView never appeared')
  const p = await wv.page()
  await p.waitForSelector('.m-nav', { timeout: 30_000 })
  return p
}

// Fresh install: clear data, timers' notifications allowed (the first-timer prompt is the
// system's own dialog), microphone denied for good so the recovery path shows.
shell(`pm clear ${PKG}`)
shell(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`)
shell(`pm revoke ${PKG} android.permission.RECORD_AUDIO`)
shell(`pm set-permission-flags ${PKG} android.permission.RECORD_AUDIO user-fixed`)
shell('logcat -c')

launch()
let p = await page()
await sleep(1500)
await shot('01-first-launch')
ok(await p.isVisible('.pill'), 'first launch: Home with the Island pill')
ok((await p.locator('.m-nav-item').count()) === 4, 'Home, Games, Notebook and Settings in the tab bar')
ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling')
const safe = await p.evaluate(() => document.querySelector('.pill').getBoundingClientRect().top)
ok(safe >= 8, 'the Island sits below the status bar', safe)

// Tap the Island, type a timer.
await p.click('.pill')
await p.waitForSelector('.panel .composer-input')
await shot('02-island-open')
await p.fill('.panel .composer-input', 'set a 1 minute timer')
await p.press('.panel .composer-input', 'Enter')
await sleep(4500)
await shot('03-countdown')
const pill = await pillTime(p)
ok(/^0:[45]\d left/.test(pill ?? ''), 'the Island folds into the countdown', pill)

// Background: the OS takes over (running notification + the alarm at the deadline).
home()
ok(await until(() => /Timer running/.test(activeNotifications())), 'in the background: an ongoing "Timer running" notification')
ok(await until(() => shell('dumpsys alarm').includes(PKG)), 'and an alarm scheduled for the deadline')
writeFileSync(`${out}/dumpsys-alarm.txt`, shell('dumpsys alarm'))
await shot('04-background-notification')

// Relaunch: countdown still right; the OS notifications are withdrawn while Panda is open.
launch()
p = await page()
await sleep(1500)
const left = await pillTime(p)
ok(/^0:[1-5]\d left/.test(left ?? ''), 'relaunch: the countdown carried on from its deadline', left)
ok(await until(() => !/Timer running/.test(activeNotifications())), 'relaunch: the running notification is cleared')
await shot('05-relaunched')

// Let it finish while away.
home()
const wait = Math.max(0, (Number((left ?? '0:0').match(/0:(\d\d)/)?.[1] ?? 60) + 6) * 1000)
await sleep(wait)
ok(await until(() => /Timer done/.test(activeNotifications())), 'finished while away: a "Timer done" notification')
await shot('06-done-notification')
launch()
p = await page()
await sleep(1500)
const chat = await p.evaluate(() => [...document.querySelectorAll('.mg-chat__bubble')].map((b) => b.textContent))
ok(chat.filter((t) => /done/.test(t ?? '')).length === 1 && chat.some((t) => /while you were away/.test(t ?? '')), 'back in Panda: one completion message, marked as while away', chat)

// Games: start Ink Catch, background, come back to Resume.
await p.click('.m-nav-item:has-text("Games")')
await p.click('.game-card:has-text("Ink Catch") button')
await sleep(1500)
await shot('07-ink-catch')
home()
await sleep(3000)
launch()
p = await page()
ok(await until(() => p.isVisible('text=Resume'), 8000), 'a round in progress pauses in the background and offers Resume')
await shot('08-resume')

// Voice with the microphone denied: a clear message, typing still works.
await p.click('.m-nav-item:has-text("Home")')
await p.locator('.home .btn.talk').scrollIntoViewIfNeeded()
const talk = await p.locator('.home .btn.talk').boundingBox()
await p.mouse.move(talk.x + 20, talk.y + 10)
await p.mouse.down()
await sleep(2500)
await p.mouse.up()
await sleep(500)
const toast = await p.evaluate(() => [...document.querySelectorAll('.mg-toasts__toast, .voice')].map((t) => t.textContent).join(' | '))
ok(/permission|isn’t available|type/i.test(toast), 'denied microphone: Panda says so and offers typing', toast)
await shot('09-voice-denied')
await p.fill('.home .composer-input', 'remember that tea is at four')
await p.press('.home .composer-input', 'Enter')
await sleep(800)
ok(await p.isVisible('text=Noted.'), 'typed chat works without the microphone')

// Offline: airplane mode, relaunch, play a round of Bamboo Bluff.
shell('cmd connectivity airplane-mode enable')
await sleep(1500)
shell(`am force-stop ${PKG}`)
launch()
p = await page()
await p.click('.m-nav-item:has-text("Games")')
// The force stop came after a backgrounded round: Panda reopens on it, paused.
ok(await until(() => p.isVisible('text=Resume'), 8000), 'after a force stop, the paused round is still there to resume')
await p.click('text=Back to games')
await p.click('.game-card:has-text("Bamboo Bluff") button')
await sleep(1200)
ok((await p.locator('.game').count()) > 0, 'offline: Bamboo Bluff opens and plays')
await shot('10-offline-bluff')
await p.click('.m-nav-item:has-text("Settings")')
await sleep(600)
ok(await p.isVisible('.memory-list >> text=tea is at four'), 'memory survived a force stop (Settings › Memory)')
await shot('11-settings-memory')
shell('cmd connectivity airplane-mode disable')

const log = adb('logcat', '-d', '-s', 'Capacitor/Console:E', 'chromium:E', 'AndroidRuntime:E')
writeFileSync(`${out}/logcat-errors.txt`, log)
ok(!/FATAL EXCEPTION|Uncaught/.test(log), 'no crashes or uncaught script errors in logcat')

await device.close()
const failed = results.filter((r) => !r[0])
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`)
process.exit(failed.length ? 1 : 0)

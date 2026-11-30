// Notifications adapter. The timer's end is scheduled with the OS when it starts, so it
// fires even if Panda is in the background, locked or closed; it's cancelled or
// rescheduled whenever the timer changes. On Android a quiet ongoing notification shows the
// running timer while Panda is away and taps straight back into it.
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import type { Timer } from '../../../src/shared/types.ts'

const DONE_ID = 4201
const RUNNING_ID = 4202
const isAndroid = Capacitor.getPlatform() === 'android'

export type NotifyPermission = 'granted' | 'denied' | 'prompt'

export async function notifyPermission(): Promise<NotifyPermission> {
  try {
    const p = await LocalNotifications.checkPermissions()
    return p.display === 'granted' ? 'granted' : p.display === 'denied' ? 'denied' : 'prompt'
  } catch {
    return 'denied'
  }
}

export async function askNotifyPermission(): Promise<NotifyPermission> {
  try {
    const p = await LocalNotifications.requestPermissions()
    return p.display === 'granted' ? 'granted' : 'denied'
  } catch {
    return 'denied'
  }
}

async function ensureChannel(): Promise<void> {
  if (!isAndroid) return
  await LocalNotifications.createChannel({ id: 'timers', name: 'Timers', description: 'When a Panda timer finishes', importance: 4, vibration: true })
  await LocalNotifications.createChannel({ id: 'running', name: 'Running timer', description: 'The timer that is counting down', importance: 2, vibration: false })
}

/** Withdraw both: the scheduled "done" alert and anything already showing (cancel() alone only
 *  affects pending ones, so a delivered running-timer notification would otherwise linger). */
export async function cancelTimerNotifications(): Promise<void> {
  try {
    await LocalNotifications.cancel({ notifications: [{ id: DONE_ID }, { id: RUNNING_ID }] })
  } catch {
    /* nothing scheduled */
  }
  try {
    await LocalNotifications.removeDeliveredNotificationsById({ ids: [DONE_ID, RUNNING_ID] })
  } catch {
    /* nothing showing */
  }
}

/** Mirror the timer into the OS: one "done" notification at its end, plus the Android running one. */
export async function syncTimerNotifications(timer: Timer | null, label: (t: Timer) => string): Promise<void> {
  await cancelTimerNotifications()
  if (!timer || timer.state !== 'running' || timer.endsAt === null || timer.endsAt <= Date.now()) return
  if ((await notifyPermission()) !== 'granted') return
  await ensureChannel()
  const name = timer.label ? `${timer.label} timer` : 'Timer'
  const extra = { route: 'timer' }
  const list: Parameters<typeof LocalNotifications.schedule>[0]['notifications'] = [
    { id: DONE_ID, title: 'Panda', body: `${name} done`, schedule: { at: new Date(timer.endsAt), allowWhileIdle: true }, channelId: 'timers', extra }
  ]
  if (isAndroid)
    list.push({ id: RUNNING_ID, title: `${name} running`, body: label(timer), ongoing: true, autoCancel: false, channelId: 'running', extra })
  await LocalNotifications.schedule({ notifications: list })
}

/** A tap on a timer notification opens Panda on the timer. */
export function onTimerNotificationTap(cb: () => void): () => void {
  let handle: { remove: () => Promise<void> } | null = null
  void LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
    if (e.notification.extra?.route === 'timer') cb()
  }).then((h) => (handle = h))
  return () => void handle?.remove()
}

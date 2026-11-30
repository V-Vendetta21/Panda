// Voice adapter: the phone's own speech recognizer (Android SpeechRecognizer / iOS Speech).
// Capture only starts from a deliberate press in Panda and always ends when the app goes to
// the background. When recognition isn't available, typed chat keeps working.
import { Capacitor } from '@capacitor/core'
import { SpeechRecognition } from '@capacitor-community/speech-recognition'

export type VoiceAvailability = 'ready' | 'needs-permission' | 'denied' | 'unavailable'

export const VOICE_ENGINE =
  Capacitor.getPlatform() === 'ios' ? 'iOS speech recognition' : Capacitor.getPlatform() === 'android' ? 'Android speech recognition' : 'Not available in this browser'

export async function voiceAvailability(): Promise<VoiceAvailability> {
  if (!Capacitor.isNativePlatform()) return 'unavailable'
  try {
    const { available } = await SpeechRecognition.available()
    if (!available) return 'unavailable'
    const p = await SpeechRecognition.checkPermissions()
    return p.speechRecognition === 'granted' ? 'ready' : p.speechRecognition === 'denied' ? 'denied' : 'needs-permission'
  } catch {
    return 'unavailable'
  }
}

export async function askVoicePermission(): Promise<boolean> {
  try {
    const p = await SpeechRecognition.requestPermissions()
    return p.speechRecognition === 'granted'
  } catch {
    return false
  }
}

let latest = ''
let partialHandle: { remove: () => Promise<void> } | null = null

/** Start listening; `onText` gets the running transcript. */
export async function startListening(onText: (t: string) => void): Promise<void> {
  latest = ''
  await partialHandle?.remove()
  partialHandle = await SpeechRecognition.addListener('partialResults', (d) => {
    latest = d.matches?.[0] ?? latest
    onText(latest)
  })
  await SpeechRecognition.start({ language: 'en-US', maxResults: 1, partialResults: true, popup: false })
}

/** Stop and return what was heard (may be empty). */
export async function stopListening(): Promise<string> {
  try {
    await SpeechRecognition.stop()
  } catch {
    /* already stopped */
  }
  await partialHandle?.remove()
  partialHandle = null
  return latest.trim()
}

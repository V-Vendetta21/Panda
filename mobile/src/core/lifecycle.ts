// App lifecycle adapter: background/foreground and the Android back button.
import { App } from '@capacitor/app'

export function onAppState(cb: (active: boolean) => void): () => void {
  let h: { remove: () => Promise<void> } | null = null
  void App.addListener('appStateChange', (s) => cb(s.isActive)).then((x) => (h = x))
  // Browsers (tests, the web build): the page's own visibility.
  const vis = () => cb(document.visibilityState === 'visible')
  document.addEventListener('visibilitychange', vis)
  return () => {
    void h?.remove()
    document.removeEventListener('visibilitychange', vis)
  }
}

export function onBackButton(cb: () => boolean): () => void {
  let h: { remove: () => Promise<void> } | null = null
  void App.addListener('backButton', () => {
    if (!cb()) void App.minimizeApp()
  }).then((x) => (h = x))
  return () => void h?.remove()
}

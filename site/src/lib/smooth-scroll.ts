// One Lenis instance for the page, driven by Motion's frame loop (so smooth scrolling and
// every scroll-linked animation share one requestAnimationFrame). Anchor links keep real
// URLs: the hash is pushed to history, Back returns to the previous section, and a page
// opened at #download lands there. With Reduced Motion there is no Lenis: native scroll.
import Lenis from 'lenis'
import { cancelFrame, frame } from 'motion'

let lenis: Lenis | null = null

const headerOffset = () => -((document.querySelector('.site-header') as HTMLElement | null)?.offsetHeight ?? 0) - 8

export function scrollToHash(hash: string, immediate = false): boolean {
  const id = decodeURIComponent(hash.replace(/^#/, ''))
  const el = id ? document.getElementById(id) : null
  if (!el) return false
  if (lenis) lenis.scrollTo(el, { offset: headerOffset(), immediate, duration: 1.1 })
  else el.scrollIntoView({ behavior: immediate ? 'auto' : 'smooth', block: 'start' })
  // Focus the section for keyboard and screen-reader users without a second jump.
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1')
  el.focus({ preventScroll: true })
  return true
}

export function startSmoothScroll(reduced: boolean): () => void {
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const a = (e.target as Element | null)?.closest?.('a[href^="#"]') as HTMLAnchorElement | null
    if (!a) return
    const hash = a.getAttribute('href')!
    if (hash === '#' || !document.getElementById(hash.slice(1))) return
    e.preventDefault()
    if (location.hash !== hash) history.pushState(null, '', hash)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    scrollToHash(hash)
  }
  const onPop = () => scrollToHash(location.hash || '#top')
  document.addEventListener('click', onClick)
  window.addEventListener('popstate', onPop)

  let update: ((d: { timestamp: number }) => void) | null = null
  if (!reduced) {
    lenis = new Lenis({ autoRaf: false, lerp: 0.12, smoothWheel: true, syncTouch: false })
    update = ({ timestamp }) => lenis?.raf(timestamp)
    frame.update(update, true)
  }
  // Opened with a hash (or restored by the browser): land there once layout is ready.
  if (location.hash) requestAnimationFrame(() => scrollToHash(location.hash, true))

  return () => {
    document.removeEventListener('click', onClick)
    window.removeEventListener('popstate', onPop)
    if (update) cancelFrame(update)
    lenis?.destroy()
    lenis = null
  }
}

// One Lenis instance for the page, driven by Motion's frame loop (so smooth scrolling and
// every scroll-linked animation share one requestAnimationFrame). Anchor links keep real
// URLs: the hash is pushed to history, Back returns to the previous section, and a page
// opened at #download lands there. With Reduced Motion there is no Lenis: native scroll.
import Lenis from 'lenis'
import { cancelFrame, frame } from 'motion'

let lenis: Lenis | null = null

// Sections carry `scroll-margin-top` for the sticky header (site.css); both native
// scrollIntoView and Lenis honour it, so no extra offset here.
let settle: ResizeObserver | null = null

export function scrollToHash(hash: string, immediate = false): boolean {
  const id = decodeURIComponent(hash.replace(/^#/, ''))
  const el = id ? document.getElementById(id) : null
  if (!el) return false
  const go = (now: boolean) => {
    if (lenis) lenis.scrollTo(el, { immediate: now, duration: 1.1, force: true })
    else el.scrollIntoView({ behavior: now ? 'auto' : 'smooth', block: 'start' })
  }
  go(immediate)
  // If the page above the target changes height while we land (images, the lazy scroll
  // sequence replacing its static stand-in), land again on the target's new position.
  settle?.disconnect()
  settle = new ResizeObserver(() => go(true))
  settle.observe(document.body)
  window.setTimeout(() => {
    settle?.disconnect()
    settle = null
  }, immediate ? 2500 : 1600)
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
  const onPop = () => {
    if (location.hash && scrollToHash(location.hash)) return
    if (lenis) lenis.scrollTo(0, { duration: 1.1, force: true })
    else window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  document.addEventListener('click', onClick)
  window.addEventListener('popstate', onPop)

  let update: ((d: { timestamp: number }) => void) | null = null
  if (!reduced) {
    lenis = new Lenis({ autoRaf: false, lerp: 0.12, smoothWheel: true, syncTouch: false })
    update = ({ timestamp }) => lenis?.raf(timestamp)
    frame.update(update, true)
  }
  // Opened with a hash (or restored by the browser): land there once layout is ready.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
  if (location.hash) requestAnimationFrame(() => scrollToHash(location.hash, true))

  return () => {
    document.removeEventListener('click', onClick)
    window.removeEventListener('popstate', onPop)
    if (update) cancelFrame(update)
    lenis?.destroy()
    lenis = null
  }
}

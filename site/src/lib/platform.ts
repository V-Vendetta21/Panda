import type { PlatformId } from './release.ts'

/** The visitor's desktop OS, or null on phones, tablets and anything unclear. */
export function detectPlatform(): PlatformId | null {
  if (typeof navigator === 'undefined') return null
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } }).userAgentData
  if (uaData?.mobile) return null
  const p = (uaData?.platform || navigator.platform || '').toLowerCase()
  const ua = navigator.userAgent.toLowerCase()
  if (/android|iphone|ipad|ipod/.test(ua) || (p.includes('mac') && navigator.maxTouchPoints > 1)) return null
  if (p.startsWith('win') || ua.includes('windows')) return 'windows'
  if (p.includes('mac') || ua.includes('mac os')) return 'mac'
  if (p.includes('linux') || ua.includes('linux') || ua.includes('x11')) return 'linux'
  return null
}

/** Chromium-based browsers on a Mac can say which chip the Mac has. Others can't. */
export async function detectMacArch(): Promise<'arm64' | 'x64' | null> {
  const uaData = (navigator as Navigator & { userAgentData?: { getHighEntropyValues?: (h: string[]) => Promise<{ architecture?: string }> } }).userAgentData
  try {
    const v = await uaData?.getHighEntropyValues?.(['architecture'])
    if (v?.architecture === 'arm') return 'arm64'
    if (v?.architecture === 'x86') return 'x64'
  } catch {
    /* not available */
  }
  return null
}

/** The visitor's phone or tablet OS, for pointing them at the Mobile area. */
export function detectMobileOs(): 'android' | 'ios' | null {
  if (typeof navigator === 'undefined') return null
  const ua = navigator.userAgent.toLowerCase()
  if (ua.includes('android')) return 'android'
  if (/iphone|ipad|ipod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios'
  return null
}

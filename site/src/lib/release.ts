// The release manifest is generated from the published GitHub release and its actual
// assets (scripts/release-manifest.mjs). The site never invents a download link: a
// platform without a verified build shows its status instead.
import manifestJson from '../data/release-manifest.json'

export type PlatformId = 'windows' | 'mac' | 'linux'
export type PlatformStatus = 'available' | 'testing' | 'unavailable' | 'pending'

export interface Build {
  arch: 'x64' | 'arm64'
  label: string
  packageType: string
  file: string
  size: number
  sha256: string | null
  url: string
  signed?: boolean
  /** macOS: notarized by Apple. False means the Open Anyway steps are needed the first time. */
  notarized?: boolean
  recommended?: boolean
}

export interface Platform {
  status: PlatformStatus
  note?: string
  testing?: string[]
  builds: Build[]
}

export interface Manifest {
  schema: number
  name: string
  version: string
  tag: string
  publishedAt: string | null
  prerelease?: boolean
  releaseUrl: string
  notesUrl: string
  checksumsUrl: string | null
  sourceUrl: string
  issuesUrl: string
  platforms: Record<PlatformId, Platform>
  mobile?: MobileRelease
}

// ---------------------------------------------------------------- mobile

export type MobileId = 'android' | 'ios'
/** "available", "public-beta" and "preview" need at least one verified link before an install button shows. */
export type MobileStatus = 'available' | 'public-beta' | 'preview' | 'private-beta' | 'in-development'

export interface MobileLink {
  kind: 'play' | 'apk' | 'app-store' | 'testflight'
  label: string
  url: string
  /** Opened from a signed-out session and confirmed to install. Unverified links never render. */
  verified: boolean
  version?: string
  sha256?: string
  size?: number
}

export interface MobilePlatform {
  status: MobileStatus
  minOs: string
  devices: string
  note?: string
  links: MobileLink[]
}

export interface MobileRelease {
  version: string
  android: MobilePlatform
  ios: MobilePlatform
}

export const MOBILE_NAME: Record<MobileId, string> = { android: 'Android', ios: 'iPhone & iPad' }
export const MOBILE_STATUS: Record<MobileStatus, string> = {
  available: 'Available',
  'public-beta': 'Public beta',
  preview: 'Preview',
  'private-beta': 'Private beta',
  'in-development': 'In development'
}

/** Links that may become install buttons: verified, https, and the platform is open to the public. */
export function installLinks(p: MobilePlatform): MobileLink[] {
  if (p.status !== 'available' && p.status !== 'public-beta' && p.status !== 'preview') return []
  return p.links.filter((l) => l.verified && l.url.startsWith('https://'))
}

export const manifest = manifestJson as Manifest

export const PLATFORM_NAME: Record<PlatformId, string> = { windows: 'Windows', mac: 'macOS', linux: 'Linux' }

export function formatSize(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(0)} MB`
}

export function formatDate(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en', { year: 'numeric', month: 'long', day: 'numeric' })
}

export const isAvailable = (id: PlatformId) => manifest.platforms[id].status === 'available' && manifest.platforms[id].builds.length > 0

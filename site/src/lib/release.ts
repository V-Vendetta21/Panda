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

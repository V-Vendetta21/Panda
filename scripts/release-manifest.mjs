// Build Panda's public release manifest from a published GitHub release and its actual assets
// (names, sizes, URLs from the GitHub API; SHA-256 from the release's SHA256SUMS.txt). The
// download site reads this file, so a new release updates the buttons.
//
//   node scripts/release-manifest.mjs --tag v0.3.2 [--out release-manifest.json]
//   node scripts/release-manifest.mjs --latest --out site/src/data/release-manifest.json
//   node scripts/release-manifest.mjs --sums dist/release   (write SHA256SUMS.txt for files in a folder)
//
// Options: --repo owner/name (default V-Vendetta21/Panda), --status release-status.json (platform
// availability notes; defaults to the release's own release-status.json asset). Uses
// GITHUB_TOKEN when set, but only ever reads public data.

import { createHash } from 'node:crypto'
import { createReadStream, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const args = process.argv.slice(2)
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`)
  return i === -1 ? dflt : args[i + 1]
}
const has = (name) => args.includes(`--${name}`)
const repo = opt('repo', 'V-Vendetta21/Panda')

async function sha256(file) {
  const h = createHash('sha256')
  await new Promise((ok, fail) => createReadStream(file).on('data', (d) => h.update(d)).on('end', ok).on('error', fail))
  return h.digest('hex')
}

if (has('sums')) {
  const dir = opt('sums')
  const files = readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile() && !/^(SHA256SUMS\.txt|release-.*\.json)$/.test(f)).sort()
  const lines = []
  for (const f of files) lines.push(`${await sha256(join(dir, f))}  ${f}`)
  writeFileSync(join(dir, 'SHA256SUMS.txt'), lines.join('\n') + '\n')
  console.log(lines.join('\n'))
  process.exit(0)
}

const headers = { accept: 'application/vnd.github+json', 'user-agent': 'panda-release-manifest' }
if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`
const api = async (path) => {
  const r = await fetch(`https://api.github.com/repos/${repo}${path}`, { headers })
  if (!r.ok) throw new Error(`GitHub API ${path}: ${r.status} ${r.statusText}`)
  return r.json()
}
const download = async (url) => {
  const r = await fetch(url, { headers: { 'user-agent': headers['user-agent'] }, redirect: 'follow' })
  if (!r.ok) throw new Error(`download ${url}: ${r.status}`)
  return r.text()
}

const release = has('latest') ? await api('/releases/latest') : await api(`/releases/tags/${opt('tag')}`)
const assets = release.assets.map((a) => ({ name: a.name, size: a.size, url: a.browser_download_url }))
const find = (re) => assets.find((a) => re.test(a.name))

// If the release already carries a manifest, it is the source of truth.
const published = find(/^release-manifest\.json$/)
if (has('latest') && published && !has('rebuild')) {
  const text = await download(published.url)
  writeFileSync(opt('out', 'release-manifest.json'), text)
  console.log(`release-manifest.json from ${release.tag_name}`)
  process.exit(0)
}

const sumsAsset = find(/^SHA256SUMS\.txt$/)
const sums = new Map()
if (sumsAsset) for (const line of (await download(sumsAsset.url)).split('\n')) {
  const m = line.match(/^([0-9a-f]{64})\s+\*?(.+)$/)
  if (m) sums.set(m[2].trim(), m[1])
}
let status = {}
const statusFile = opt('status')
if (statusFile) status = JSON.parse(readFileSync(statusFile, 'utf8'))
else if (find(/^release-status\.json$/)) status = JSON.parse(await download(find(/^release-status\.json$/).url))

const build = (asset, arch, packageType, label, extra = {}) =>
  asset
    ? { arch, label, packageType, file: asset.name, size: asset.size, sha256: sums.get(asset.name) ?? null, url: asset.url, ...extra }
    : null
const version = release.tag_name.replace(/^v/, '')
const platforms = {
  windows: {
    builds: [build(find(/^Panda-Setup-.*\.exe$/), 'x64', 'Installer (.exe)', 'Windows 10 or 11, 64-bit', { signed: false })].filter(Boolean)
  },
  mac: {
    builds: [
      build(find(/-mac-arm64\.zip$/), 'arm64', 'App in a .zip', 'Apple Silicon (M1 or later)', { notarized: !/not notarized/i.test(status.mac?.note ?? '') }),
      build(find(/-mac-x64\.zip$/), 'x64', 'App in a .zip', 'Intel', { notarized: !/not notarized/i.test(status.mac?.note ?? '') })
    ].filter(Boolean)
  },
  linux: {
    builds: [
      build(find(/-linux-amd64\.deb$/), 'x64', 'Debian/Ubuntu package (.deb)', 'Ubuntu 22.04+, Debian 12+ (x86-64)', { recommended: true }),
      build(find(/-linux-x86_64\.AppImage$/), 'x64', 'AppImage', 'Other distributions (x86-64)')
    ].filter(Boolean)
  }
}
for (const [id, p] of Object.entries(platforms)) {
  const s = status[id] ?? {}
  p.status = s.status ?? (p.builds.length ? 'available' : 'unavailable')
  if (s.note) p.note = s.note
  if (s.testing) p.testing = s.testing
}

// The mobile section isn't part of a desktop GitHub release: it's kept by hand in the site's
// manifest (store, TestFlight and signed-APK links go in only once verified) and carried over.
let mobile
try {
  mobile = JSON.parse(readFileSync(opt('mobile-from', 'site/src/data/release-manifest.json'), 'utf8')).mobile
} catch {
  mobile = undefined
}

// The Android preview APK from this release: a verified download link once the release
// workflow installed this exact file on an emulator and its device check passed.
const apk = find(/-android-preview\.apk$/)
if (mobile && apk && status.android?.verified) {
  const apkVersion = apk.name.match(/^Panda-(.+)-android-preview\.apk$/)?.[1] ?? mobile.version
  mobile = {
    ...mobile,
    android: {
      ...mobile.android,
      status: 'preview',
      note: 'A preview build, signed with a development key: install it by sideloading. Each new preview has a different signature, so uninstall the old one first. Not on Google Play yet.',
      links: [{ kind: 'apk', label: 'Download APK', url: apk.url, verified: true, version: apkVersion, sha256: sums.get(apk.name) ?? undefined, size: apk.size }]
    }
  }
}

const manifest = {
  schema: 1,
  name: 'Panda',
  version,
  tag: release.tag_name,
  publishedAt: release.published_at,
  prerelease: release.prerelease,
  releaseUrl: release.html_url,
  notesUrl: release.html_url,
  checksumsUrl: sumsAsset?.url ?? null,
  sourceUrl: `https://github.com/${repo}`,
  issuesUrl: `https://github.com/${repo}/issues`,
  platforms,
  ...(mobile ? { mobile } : {})
}
const missing = Object.values(platforms).flatMap((p) => p.builds).filter((b) => !b.sha256)
if (missing.length) console.warn(`warning: no checksum for ${missing.map((b) => b.file).join(', ')}`)
const out = opt('out', 'release-manifest.json')
writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n')
console.log(`${basename(out)}: Panda ${version}, ${Object.entries(platforms).map(([k, p]) => `${k} ${p.status} (${p.builds.length})`).join(', ')}`)

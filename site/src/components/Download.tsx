import { useEffect, useState, type ReactNode } from 'react'
import { AnimatedTabs } from '../layerwake/animated-tabs.tsx'
import { SpringAccordion } from '../layerwake/spring-accordion.tsx'
import { detectMacArch } from '../lib/platform.ts'
import { formatDate, formatSize, manifest, PLATFORM_NAME, type Build, type PlatformId } from '../lib/release.ts'
import { Sym, type SymbolName } from './Symbol.tsx'

const ORDER: PlatformId[] = ['windows', 'mac', 'linux']
const ICON: Record<PlatformId, SymbolName> = { windows: 'monitor', mac: 'laptop', linux: 'terminal' }

function Code({ children }: { children: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <span className="code-line">
      <code>{children}</code>
      <button
        type="button"
        className="icon-btn"
        aria-label={copied ? 'Copied' : 'Copy command'}
        onClick={() => {
          void navigator.clipboard?.writeText(children).then(() => {
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1400)
          })
        }}
      >
        <Sym name={copied ? 'check' : 'copy'} size={15} />
      </button>
    </span>
  )
}

function steps(b: Build): ReactNode[] {
  if (b.file.endsWith('.exe'))
    return [
      <>Open <strong>{b.file}</strong> from your Downloads.</>,
      b.signed ? <>Follow the installer. It installs for you only, without admin rights.</> : <>The installer isn’t code-signed yet, so Windows SmartScreen asks first: choose <strong>More info</strong>, then <strong>Run anyway</strong>.</>,
      <>Panda appears in the bottom-right corner, and Panda Island at the top of the screen.</>
    ]
  if (b.file.endsWith('.deb'))
    return [
      <>Install it from a terminal in your Downloads folder: <Code>{`sudo apt install ./${b.file}`}</Code></>,
      <>Open <strong>Panda</strong> from your applications. No extra libraries needed; it adds a menu entry and an AppArmor profile for Chromium’s sandbox.</>
    ]
  if (b.file.endsWith('.AppImage'))
    return [
      <>Make it executable and run it: <Code>{`chmod +x ${b.file} && ./${b.file}`}</Code></>,
      <>Needs <code>libfuse2</code>: on Ubuntu 24.04 <code>sudo apt install libfuse2t64</code>, on 22.04 <code>sudo apt install libfuse2</code>. Without it the AppImage won’t start.</>
    ]
  if (b.notarized === false)
    return [
      <>Double-click the zip, then drag <strong>Panda</strong> into Applications.</>,
      <>Open Panda. macOS says it can’t check Panda for malicious software, because Panda isn’t notarized by Apple yet: choose <strong>Done</strong>.</>,
      <>Open <strong>System Settings › Privacy &amp; Security</strong>, scroll down to “Panda was blocked”, choose <strong>Open Anyway</strong> and confirm. You only do this once.</>,
      <>Panda lives in the menu bar (no Dock icon); allow the microphone when you first use push-to-talk.</>
    ]
  return [
    <>Double-click the zip, then drag <strong>Panda</strong> into Applications.</>,
    <>Open Panda. It lives in the menu bar (no Dock icon); allow the microphone when you first use push-to-talk.</>
  ]
}

function BuildCard({ b }: { b: Build }) {
  return (
    <article className="build-card">
      <header>
        <div>
          <h4>
            {b.packageType}
            {b.recommended && <span className="tag">Recommended</span>}
          </h4>
          <p className="muted">{b.label}</p>
        </div>
        <a className="btn primary" href={b.url}>
          <Sym name="download" size={18} /> Download
        </a>
      </header>
      <dl className="facts">
        <div>
          <dt>Version</dt>
          <dd>{manifest.version}</dd>
        </div>
        <div>
          <dt>Architecture</dt>
          <dd>{b.arch === 'arm64' ? 'arm64 (Apple Silicon)' : 'x86-64'}</dd>
        </div>
        <div>
          <dt>Size</dt>
          <dd>{formatSize(b.size)}</dd>
        </div>
        <div>
          <dt>File</dt>
          <dd className="file">{b.file}</dd>
        </div>
      </dl>
      <ol className="install-steps">
        {steps(b).map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      {b.sha256 && (
        <details className="checksum">
          <summary>SHA-256</summary>
          <code>{b.sha256}</code>
        </details>
      )}
    </article>
  )
}

function StatusCard({ id }: { id: PlatformId }) {
  const p = manifest.platforms[id]
  const title = p.status === 'testing' ? 'In testing' : p.status === 'pending' ? 'Coming with the first release' : 'Not available yet'
  return (
    <article className="build-card status" data-status={p.status}>
      <header>
        <div>
          <h4>
            <Sym name={p.status === 'testing' ? 'flag' : 'info'} size={18} /> {PLATFORM_NAME[id]}: {title}
          </h4>
          {p.note && <p>{p.note}</p>}
          {id === 'mac' && p.status === 'testing' && (
            <p className="muted">
              The Apple Silicon and Intel builds pass their packaged checks (architecture, signature, resources, launch and quit) on Apple’s own
              hardware, but macOS blocks downloaded apps that aren’t signed with a Developer ID and notarized. They’ll appear here once they are.
            </p>
          )}
        </div>
        <a className="btn" href={manifest.notesUrl}>
          Release notes <Sym name="external" size={15} />
        </a>
      </header>
    </article>
  )
}

function MacPanel() {
  const p = manifest.platforms.mac
  const [arch, setArch] = useState<'arm64' | 'x64'>('arm64')
  useEffect(() => {
    void detectMacArch().then((a) => a && setArch(a))
  }, [])
  if (p.status !== 'available' || !p.builds.length) return <StatusCard id="mac" />
  const b = p.builds.find((x) => x.arch === arch) ?? p.builds[0]
  return (
    <>
      <fieldset className="arch-choice">
        <legend>Which Mac do you have?</legend>
        {(['arm64', 'x64'] as const).map((a) => (
          <label key={a} className={arch === a ? 'on' : ''}>
            <input type="radio" name="mac-arch" value={a} checked={arch === a} onChange={() => setArch(a)} />
            {a === 'arm64' ? 'Apple Silicon (M1 or later)' : 'Intel'}
          </label>
        ))}
        <p className="muted small">
          Not sure? Apple menu → <strong>About This Mac</strong>: “Chip: Apple M…” means Apple Silicon; “Processor: Intel” means Intel.
        </p>
      </fieldset>
      {p.note && (
        <p className="platform-note">
          <Sym name="info" size={16} /> {p.note}
        </p>
      )}
      <BuildCard b={b} />
    </>
  )
}

function Panel({ id }: { id: PlatformId }) {
  if (id === 'mac') return <MacPanel />
  const p = manifest.platforms[id]
  if (p.status !== 'available' || !p.builds.length) return <StatusCard id={id} />
  return (
    <div className="build-list">
      {p.note && (
        <p className="platform-note">
          <Sym name="info" size={16} /> {p.note}
        </p>
      )}
      {p.builds.map((b) => (
        <BuildCard key={b.file} b={b} />
      ))}
    </div>
  )
}

export function Download({ detected }: { detected: PlatformId | null }) {
  const [tab, setTab] = useState<PlatformId>(detected ?? 'windows')
  useEffect(() => {
    const fromHash = () => {
      const m = location.hash.match(/^#download-(windows|mac|linux)$/)
      if (m) setTab(m[1] as PlatformId)
    }
    fromHash()
    window.addEventListener('hashchange', fromHash)
    return () => window.removeEventListener('hashchange', fromHash)
  }, [])

  const tabs = ORDER.map((id) => ({
    id,
    label: PLATFORM_NAME[id],
    badge: (
      <>
        <Sym name={ICON[id]} size={17} className="tab-icon" />
        {id === detected && <span className="tab-badge">This computer</span>}
        {manifest.platforms[id].status !== 'available' && <span className="tab-badge muted">{manifest.platforms[id].status === 'testing' ? 'Testing' : 'Soon'}</span>}
      </>
    ),
    content: <Panel id={id} />
  }))

  return (
    <section id="download" className="section download" aria-labelledby="download-title">
      <div className="section-head">
        <h2 id="download-title">Download Panda</h2>
        <p>
          Version {manifest.version}
          {manifest.publishedAt && <> · released {formatDate(manifest.publishedAt)}</>} · free, and it works offline.
        </p>
      </div>
      <div className="download-grid">
        <div className="download-main">
          <AnimatedTabs tabs={tabs} label="Choose your operating system" value={tab} onChange={(id) => setTab(id as PlatformId)} className="os-tabs" />
          <p className="all-downloads">
            <a href={manifest.releaseUrl}>
              <Sym name="download" size={16} /> All downloads
            </a>
            {manifest.checksumsUrl && (
              <a href={manifest.checksumsUrl}>
                <Sym name="shield" size={16} /> SHA256SUMS.txt
              </a>
            )}
          </p>
        </div>
        <aside className="requirements" aria-label="Requirements and install notes">
          <h3>Requirements</h3>
          <SpringAccordion
            key={tab}
            defaultOpen={tab}
            items={[
              {
                id: 'windows',
                title: 'Windows',
                content: (
                  <ul>
                    <li>Windows 10 or 11, 64-bit (x86-64).</li>
                    <li>About 450 MB of disk space; installs for your user only.</li>
                    <li>Not code-signed yet: SmartScreen asks you to confirm the first time.</li>
                    <li>Uninstalling keeps your notes and settings in %APPDATA%\Panda.</li>
                  </ul>
                )
              },
              {
                id: 'mac',
                title: 'macOS',
                content: (
                  <ul>
                    <li>macOS 12 Monterey or later, Apple Silicon or Intel.</li>
                    <li>Panda lives in the menu bar; push-to-talk asks for microphone access once.</li>
                    <li>Panda stays on the desktop on macOS: perching on other windows isn’t available there yet.</li>
                    <li>Downloads open here once the builds are signed with a Developer ID and notarized.</li>
                  </ul>
                )
              },
              {
                id: 'linux',
                title: 'Linux (X11 and Wayland)',
                content: (
                  <ul>
                    <li>x86-64. Checked on Ubuntu 24.04 (.deb and AppImage, with Ubuntu’s AppArmor restriction on) and Ubuntu 22.04 (AppImage), with real clicks and typing.</li>
                    <li>The AppImage needs libfuse2 (libfuse2t64 on Ubuntu 24.04); the .deb needs nothing extra.</li>
                    <li>X11: everything works, including perching on other windows.</li>
                    <li>
                      Wayland: Panda restarts itself through XWayland so the Island can sit at the top of the screen. It can only perch on apps that also run
                      through XWayland, and some compositors decide where its windows go. If a shortcut doesn’t respond, use the Island or the tray.
                    </li>
                    <li>The tray icon needs AppIndicator support (on by default on Ubuntu; GNOME elsewhere needs the AppIndicator extension).</li>
                  </ul>
                )
              }
            ]}
          />
        </aside>
      </div>
    </section>
  )
}

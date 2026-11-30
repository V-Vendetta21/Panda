import { motion } from 'motion/react'
import { lazy, Suspense, useEffect, useState } from 'react'
import stickerSrc from './assets/panda-logo.png'
import { DesktopPreview } from './components/DesktopPreview.tsx'
import { IslandDemo } from './components/IslandDemo.tsx'
import { StaticStory } from './components/StaticStory.tsx'
import { Download } from './components/Download.tsx'
import { Mobile } from './components/Mobile.tsx'
import { Sym } from './components/Symbol.tsx'
import { RELEASE_HIGHLIGHTS } from './data/release-notes.ts'
import { ExpandableCard } from './layerwake/expandable-card.tsx'
import { detectMobileOs, detectPlatform } from './lib/platform.ts'
import { formatDate, manifest, MOBILE_NAME, PLATFORM_NAME } from './lib/release.ts'
import { startSmoothScroll } from './lib/smooth-scroll.ts'
import { useReducedMotion } from './lib/use-reduced.ts'

// The scroll-linked sequence is the heaviest part of the page: load it after first paint.
const ScrollStory = lazy(() => import('./components/ScrollStory.tsx'))

export function App() {
  const reduced = useReducedMotion()
  const [platform] = useState(detectPlatform)
  const [mobileOs] = useState(detectMobileOs)
  useEffect(() => startSmoothScroll(reduced), [reduced])

  const cta = platform ? `Download for ${PLATFORM_NAME[platform]}` : 'Download Panda'
  return (
    <>
      <a className="skip" href="#download">
        Skip to downloads
      </a>
      <header className="site-header">
        <nav className="nav" aria-label="Main">
          <a className="brand" href="#top" aria-label="Panda, back to top">
            <img src={stickerSrc} alt="" width={30} height={27} /> Panda
          </a>
          <div className="nav-links">
            <a href="#see-panda">See Panda</a>
            <a href="#download">Download</a>
            <a href="#mobile">Mobile</a>
            <a href="#release-notes">Release notes</a>
          </div>
          <a className="btn primary small header-cta" href="#download">
            <Sym name="download" size={16} /> Download
          </a>
        </nav>
      </header>

      <main id="top">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow">A desktop companion for Windows, macOS and Linux</p>
            <h1 id="hero-title">A little panda that sits on your windows and keeps you on track.</h1>
            <p className="lede">
              Panda perches on the app you’re working in. Panda Island, a small pill at the top of your screen, takes a typed or spoken request: a timer, a
              note, a question. It runs on your computer and works offline.
            </p>
            <div className="hero-actions">
              <a className="btn primary big" href="#download">
                <Sym name="download" size={20} /> {cta}
              </a>
              {mobileOs && manifest.mobile && (
                <a className="btn big mobile-cta" href="#mobile">
                  <Sym name="phone" size={20} /> Panda for {MOBILE_NAME[mobileOs]}
                </a>
              )}
              <a className="btn big ghost" href="#see-panda">
                <Sym name="play" size={18} /> See Panda in action
              </a>
            </div>
            <p className="hero-meta">
              Version {manifest.version} · free · speech is turned into text on your computer
            </p>
          </div>
          <div className="hero-visual">
            <DesktopPreview label="Demo preview" />
          </div>
        </section>

        <section id="see-panda" className="section" aria-labelledby="see-title">
          <div className="section-head">
            <h2 id="see-title">See Panda</h2>
            <p>From landing on your window to a countdown at the top of the screen.</p>
          </div>
          {reduced ? (
            <StaticStory />
          ) : (
            <Suspense fallback={<StaticStory />}>
              <ScrollStory />
            </Suspense>
          )}

          <div className="try-grid">
            <div className="try-copy">
              <h3>Try the Island</h3>
              <p>Click the pill, start a timer, and watch it fold back into a countdown. This is a demo running in your browser; the app does the same with a typed or spoken request.</p>
              <ExpandableCard title="Panda Island up close" summary="The real Island: a request, Panda’s reply, the running timer.">
                <div className="shot-pair">
                  <img src="./shots/island-timer-chat.png" width={428} height={566} alt="Panda Island with the request “set a 20 minute timer”, Panda’s reply, and a 19:59 timer" loading="lazy" />
                  <img src="./shots/island-countdown.png" width={246} height={62} alt="The Island folded into a countdown pill reading 19:57" loading="lazy" />
                </div>
              </ExpandableCard>
              <ExpandableCard title="Three small games" summary="Bamboo Bluff, Pawprint Pattern and Ink Catch, under a minute each.">
                <div className="shot-pair">
                  <img src="./shots/bamboo-bluff.png" width={428} height={517} alt="Bamboo Bluff in the Island: two hints, three tiles, the bamboo found under tile 1" loading="lazy" />
                  <img src="./shots/island-games.png" width={428} height={359} alt="The Games tab listing Bamboo Bluff, Pawprint Pattern and Ink Catch" loading="lazy" />
                </div>
              </ExpandableCard>
            </div>
            <IslandDemo reduced={reduced} />
          </div>

          <ul className="feature-cards">
            {[
              { icon: 'shield' as const, title: 'Yours, on your computer', body: 'Timers, memory, notes and speech-to-text run locally. Chat with Claude, OpenAI or Groq only if you add a key.' },
              { icon: 'clock' as const, title: 'Timers that don’t drift', body: 'Counted from an end time, so sleep and restarts can’t throw them off. Finishing never steals your focus.' },
              { icon: 'games' as const, title: 'Small breaks', body: 'Three games in the Island, and a right-click “Surprise me” for a backflip or a bamboo snack.' }
            ].map((f, i) => (
              <motion.li
                key={f.title}
                className="feature-card"
                initial={reduced ? false : { opacity: 0, y: 22 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.5 }}
                transition={{ duration: 0.55, delay: i * 0.09, ease: [0.2, 0.8, 0.2, 1] }}
              >
                <Sym name={f.icon} size={26} />
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </motion.li>
            ))}
          </ul>
        </section>

        <Download detected={platform} />

        <Mobile reduced={reduced} />

        <section id="release-notes" className="section notes" aria-labelledby="notes-title">
          <div className="section-head">
            <h2 id="notes-title">Release notes</h2>
            <p>
              Panda {manifest.version}
              {manifest.publishedAt && <> · {formatDate(manifest.publishedAt)}</>}
            </p>
          </div>
          <div className="notes-grid">
            {RELEASE_HIGHLIGHTS.map((g) => (
              <div key={g.title} className="notes-col">
                <h3>{g.title}</h3>
                <ul>
                  {g.items.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="notes-links">
            <a href={manifest.notesUrl}>
              Full notes on GitHub <Sym name="external" size={15} />
            </a>
            {manifest.checksumsUrl && (
              <a href={manifest.checksumsUrl}>
                Checksums <Sym name="shield" size={15} />
              </a>
            )}
            <a href={manifest.sourceUrl}>
              Source <Sym name="code" size={15} />
            </a>
            <a href={manifest.issuesUrl}>
              Report an issue <Sym name="flag" size={15} />
            </a>
          </p>
          <details className="limits">
            <summary>Platform status and known limitations</summary>
            <ul>
              {(['windows', 'mac', 'linux'] as const).map((id) => (
                <li key={id}>
                  <strong>{PLATFORM_NAME[id]}:</strong> {manifest.platforms[id].status === 'available' ? 'available' : manifest.platforms[id].status}
                  {manifest.platforms[id].note ? `. ${manifest.platforms[id].note}` : '.'}
                </li>
              ))}
              {manifest.mobile &&
                (['android', 'ios'] as const).map((id) => (
                  <li key={id}>
                    <strong>{MOBILE_NAME[id]}:</strong> {manifest.mobile![id].status.replace('-', ' ')}. {manifest.mobile![id].note}
                  </li>
                ))}
              <li>
                <strong>Perching</strong> works on Windows and on Linux under X11 (and XWayland apps). On macOS Panda stays on the desktop.
              </li>
            </ul>
          </details>
        </section>
      </main>

      <footer className="site-footer">
        <img src={stickerSrc} alt="" width={36} height={33} />
        <p>
          Panda {manifest.version} ·{' '}
          <a href={manifest.sourceUrl}>GitHub</a> · <a href={manifest.issuesUrl}>Issues</a> · <a href="#download">Download</a> · <a href="#mobile">Mobile</a>
        </p>
      </footer>
    </>
  )
}

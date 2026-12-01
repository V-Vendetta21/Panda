// The Mobile area: Panda for Android, iPhone and iPad. The phone preview is made of real
// screenshots of the mobile app; scrolling it into view swaps the Island's pill for the
// countdown it becomes (Lenis drives the native scroll, so Motion's useScroll follows it).
// Install buttons only appear for verified store, TestFlight or signed-APK links in the
// release manifest; until then each card says plainly where that platform stands.
import { motion, useScroll, useTransform } from "motion/react";
import { useRef } from "react";
import {
  installLinks,
  manifest,
  MOBILE_NAME,
  MOBILE_STATUS,
  type MobileId,
  type MobileLink,
} from "../lib/release.ts";
import { Sym } from "./Symbol.tsx";

const DESCRIPTION: Record<MobileId, string> = {
  android:
    "The full Panda Island inside the app, a timer notification that taps straight back to the countdown, the three games with touch controls, and the Notebook. Floating Panda over other apps is planned as an opt-in extra.",
  ios: "The Island at the top of the app, timers that hand off to a notification when you leave Panda, the three games and the Notebook, laid out for iPhone and for iPad in portrait, landscape and Split View. A Live Activity countdown is planned.",
};

const LINK_ICON: Record<MobileLink["kind"], "download" | "external"> = {
  apk: "download",
  play: "external",
  "app-store": "external",
  testflight: "external",
};

function MobileCard({ id }: { id: MobileId }) {
  const m = manifest.mobile!;
  const p = m[id];
  const links = installLinks(p);
  return (
    <article
      className="build-card mobile-card"
      data-status={p.status}
      aria-labelledby={`mobile-${id}-title`}
    >
      <header>
        <div>
          <h3 id={`mobile-${id}-title`}>
            <Sym name="phone" size={19} /> {MOBILE_NAME[id]}
          </h3>
          <p className="muted">
            {p.devices} · {p.minOs}
          </p>
        </div>
        <span className="status-pill" data-status={p.status}>
          {MOBILE_STATUS[p.status]}
        </span>
      </header>
      <p>{DESCRIPTION[id]}</p>
      {links.length ? (
        <>
          <div className="mobile-links">
            {links.map((l) => (
              <a
                key={l.url}
                className={`btn ${l.kind === "apk" ? "" : "primary"}`}
                href={l.url}
              >
                <Sym name={LINK_ICON[l.kind]} size={17} /> {l.label}
              </a>
            ))}
            {links
              .filter((l) => l.kind === "apk")
              .map((l) => (
                <div key={l.url} className="apk-info">
                  <p className="muted small">
                    APK {l.version ?? m.version}
                    {l.size ? ` · ${(l.size / 1024 / 1024).toFixed(0)} MB` : ""}
                    {p.status === "preview" ? " · preview build" : ""}
                  </p>
                  <ol className="install-steps">
                    <li>
                      Open the downloaded APK on your phone or tablet. Android
                      asks to allow installs from your browser or Files app:
                      allow it for this install.
                    </li>
                    <li>
                      Choose <strong>Install</strong>, then open Panda. It asks
                      for notifications when you start your first timer.
                    </li>
                    {p.status === "preview" && (
                      <li>
                        Updating to a newer preview? Uninstall this one first:
                        each preview build has a different signature.
                      </li>
                    )}
                  </ol>
                  {l.sha256 && (
                    <details className="checksum">
                      <summary>SHA-256</summary>
                      <code>{l.sha256}</code>
                    </details>
                  )}
                </div>
              ))}
          </div>
          {p.note && (
            <p className="mobile-status-note">
              <Sym name="info" size={16} /> {p.note}
            </p>
          )}
        </>
      ) : (
        <p className="mobile-status-note">
          <Sym name="info" size={16} />{" "}
          {p.note ?? "Not available to install yet."}
        </p>
      )}
    </article>
  );
}

function PhonePreview({ reduced }: { reduced: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "center center"],
  });
  // A wipe from the top: the pill turns into the countdown first, then the rest of the screen.
  const reveal = useTransform(scrollYProgress, [0.45, 0.95], [100, 0]);
  const clipPath = useTransform(reveal, (v) => `inset(0 0 ${v}% 0)`);
  const countdown = useTransform(scrollYProgress, [0.5, 0.7], [0, 1]);
  const pillHint = useTransform(scrollYProgress, [0.5, 0.7], [1, 0]);
  if (reduced)
    return (
      <div className="phone-pair">
        <figure className="phone">
          <img
            src="./shots/mobile-home.png"
            width={393}
            height={852}
            alt="Panda's Home screen on a phone: the Island pill at the top, Panda lounging on a sheet of paper, quick timers"
            loading="lazy"
          />
          <figcaption>Home</figcaption>
        </figure>
        <figure className="phone">
          <img
            src="./shots/mobile-countdown.png"
            width={393}
            height={852}
            alt="After “set a 20 minute timer for tea”, the Island at the top shows a 19:56 countdown with a progress ring"
            loading="lazy"
          />
          <figcaption>A timer running</figcaption>
        </figure>
      </div>
    );
  return (
    <div className="phone-stage" ref={ref}>
      <figure className="phone">
        <div className="phone-screen">
          <img
            src="./shots/mobile-home.png"
            width={393}
            height={852}
            alt="Panda's Home screen on a phone: the Island pill at the top, Panda lounging on a sheet of paper, quick timers"
            loading="lazy"
          />
          <motion.img
            className="phone-overlay"
            style={{ clipPath }}
            src="./shots/mobile-countdown.png"
            width={393}
            height={852}
            alt="After “set a 20 minute timer for tea”, the Island at the top shows a 19:56 countdown with a progress ring"
            loading="lazy"
          />
        </div>
        <figcaption>
          <motion.span style={{ opacity: pillHint }}>
            The Island, a small pill…
          </motion.span>
          <motion.span style={{ opacity: countdown }}>
            …becomes the countdown.
          </motion.span>
        </figcaption>
      </figure>
    </div>
  );
}

export function Mobile({ reduced }: { reduced: boolean }) {
  if (!manifest.mobile) return null;
  return (
    <section
      id="mobile"
      className="section mobile"
      aria-labelledby="mobile-title"
      tabIndex={-1}
    >
      <div className="section-head">
        <h2 id="mobile-title">Panda on your phone</h2>
        <p>
          The same Stickified Panda, made for touch. Tap the Island to set a
          timer, lock your phone, then come back and play a game. Mac apps are
          in the <a href="#download">desktop downloads</a>.
        </p>
      </div>
      <div className="mobile-grid">
        <PhonePreview reduced={reduced} />
        <div className="mobile-cards">
          <MobileCard id="android" />
          <MobileCard id="ios" />
          <div className="mobile-thumbs">
            <figure>
              <img
                src="./shots/mobile-island.png"
                width={393}
                height={852}
                alt="The Island opened on a phone: chat, timer buttons, quick actions, a typed request and Hold to talk"
                loading="lazy"
              />
              <figcaption>The Island, open</figcaption>
            </figure>
            <figure>
              <img
                src="./shots/mobile-games.png"
                width={393}
                height={852}
                alt="Bamboo Bluff on a phone: Panda’s hint and three tiles to tap"
                loading="lazy"
              />
              <figcaption>Bamboo Bluff</figcaption>
            </figure>
          </div>
          <p className="muted small">
            Screenshots of the mobile app as it is now, in development. Version{" "}
            {manifest.mobile.version}.
          </p>
        </div>
      </div>
    </section>
  );
}

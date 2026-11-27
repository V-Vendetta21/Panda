// Props for the "Surprise me" stunts, the sleep cycle and Panda's little reactions. All
// coordinates are scene units (the 132 × 172 character box; the head sits at 14,4 and is
// 104 × 90, the eyes around y 57, the seat line at y 132, the feet at y 160). Props may
// reach outside the box: during a stunt the window is a larger stage around it.
// Everything here is drawn for Panda (no third-party art), in the same marker style.

import type { StuntName } from '../../../shared/stunts.ts'
import { Sym } from '../symbols/Symbol.tsx'

const INK = '#2a2c3b'

/** One bamboo shoot, bottom-centre at 0,0, pointing up. */
function Shoot({ h = 22, w = 6, nodes = 2 }: { h?: number; w?: number; nodes?: number }) {
  return (
    <g className="shoot-g">
      <rect x={-w / 2} y={-h} width={w} height={h} rx={w / 2} className="cane" />
      {Array.from({ length: nodes }, (_, i) => (
        <path key={i} d={`M${-w / 2} ${(-h * (i + 1)) / (nodes + 1)}h${w}`} className="node" />
      ))}
      <path d={`M0 ${-h + 2}c4 -5 9 -6 12 -5c-4 3 -8 5 -12 5z`} className="leaf" />
    </g>
  )
}

/** Layer behind Panda's body: spotlight, the bamboo stalk, the rocket's nose cone, the leaf parachute. */
export function BackProps({ stunt }: { stunt: StuntName | null }) {
  if (stunt === 'juggle')
    return (
      <svg className="props back spotlight" viewBox="-40 -180 212 352" style={{ left: -40, top: -180, width: 212, height: 352 }} aria-hidden="true">
        <defs>
          <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff3c9" stopOpacity="0.05" />
            <stop offset="1" stopColor="#fff3c9" stopOpacity="0.55" />
          </linearGradient>
        </defs>
        <path className="beam" d="M48 -180 H84 L150 160 H-18 Z" fill="url(#beam)" />
        <ellipse className="pool" cx="66" cy="162" rx="70" ry="9" fill="#fff3c9" />
      </svg>
    )
  if (stunt === 'bamboo')
    return (
      <svg className="props back stalk" viewBox="100 -110 100 272" style={{ left: 100, top: -110, width: 100, height: 272 }} aria-hidden="true">
        <g className="stalk-g" data-hit>
          <rect x="128" y="-80" width="12" height="240" rx="6" className="cane" />
          {[-40, 0, 40, 80, 120].map((y) => (
            <path key={y} d={`M127 ${y}h14`} className="node" />
          ))}
          <g className="stalk-leaves">
            <path d="M134 -78c10 -14 26 -18 34 -16c-8 8 -20 14 -34 16z" className="leaf" />
            <path d="M134 -60c-10 -12 -24 -14 -30 -12c6 8 18 12 30 12z" className="leaf" />
            <path d="M134 -20c12 -8 24 -8 30 -5c-8 6 -18 8 -30 5z" className="leaf" />
          </g>
          <ellipse cx="134" cy="160" rx="16" ry="3.5" className="dirt" />
        </g>
        <g className="snap-burst">
          <path d="M120 150l-10 -8M148 150l10 -8M134 146v-12" />
        </g>
      </svg>
    )
  if (stunt === 'rocket')
    return (
      <svg className="props back rocket-back" viewBox="-40 -70 212 330" style={{ left: -40, top: -70, width: 212, height: 330 }} aria-hidden="true">
        {/* nose cone peeking above Panda's ears */}
        <path className="cone" d="M66 -52 C40 -28 30 10 30 104 H102 C102 10 92 -28 66 -52 Z" />
        <path className="cone-band" d="M44 -8 Q66 -16 88 -8" />
        {/* leaf parachute (shown from the eject on) */}
        <g className="chute">
          <path className="canopy" d="M-14 -40 C0 -96 132 -96 146 -40 C120 -52 96 -50 66 -44 C36 -50 12 -52 -14 -40 Z" />
          <path className="rib" d="M66 -86 V-44 M28 -74 L40 -46 M104 -74 L92 -46" />
          <path className="string" d="M-12 -40 L36 92 M146 -40 L96 92" />
        </g>
      </svg>
    )
  return null
}

/** Between the body and the head: the rocket body, the snack, the juggled shoots. */
export function MidProps({ stunt }: { stunt: StuntName | null }) {
  if (stunt === 'rocket')
    return (
      <svg className="props mid rocket" viewBox="-40 -70 212 330" style={{ left: -40, top: -70, width: 212, height: 330 }} aria-hidden="true">
        <g className="rocket-body" data-hit>
          <path className="fin" d="M30 160 L8 206 L32 200 Z M102 160 L124 206 L100 200 Z" />
          <path className="hull" d="M28 104 H104 V194 Q66 210 28 194 Z" />
          <path className="band" d="M28 122 H104" />
          <circle className="porthole" cx="66" cy="160" r="15" />
          <path className="emblem" d="M66 170 V150 M66 158 c5 -2 8 -5 9 -9 M66 162 c-5 -1 -8 -4 -8 -8" />
          <path className="nozzle" d="M50 200 H82 L78 212 H54 Z" />
          <path className="rim" d="M26 104 H106" />
        </g>
        <g className="flame">
          <path className="outer" d="M52 212 C50 232 58 248 66 258 C74 248 82 232 80 212 Z" />
          <path className="inner" d="M58 212 C57 226 62 236 66 242 C70 236 75 226 74 212 Z" />
        </g>
        <g className="puffs">
          {[0, 1, 2, 3, 4].map((i) => (
            <circle key={i} className={`puff p${i}`} cx="66" cy="214" r="7" />
          ))}
        </g>
        <g className="poof">
          {[[-20, -10], [16, -18], [26, 12], [-14, 18], [0, 0]].map(([x, y], i) => (
            <circle key={i} cx={66 + x} cy={150 + y} r={i === 4 ? 30 : 20} />
          ))}
        </g>
      </svg>
    )
  if (stunt === 'bamboo')
    return (
      <svg className="props mid snack" viewBox="0 0 132 172" style={{ left: 0, top: 0, width: 132, height: 172 }} aria-hidden="true">
        <g transform="translate(84 150) rotate(-18)">
          <g className="held">
          <g className="bites">
            <rect x="-6" y="-88" width="12" height="88" rx="6" className="cane" />
            {[-22, -44, -66].map((y) => (
              <path key={y} d={`M-6 ${y}h12`} className="node" />
            ))}
            <path d="M0 -86c6 -10 16 -12 22 -10c-6 6 -14 10 -22 10z" className="leaf top-leaf" />
          </g>
          </g>
        </g>
        <g className="crumbs">
          {[0, 1, 2, 3].map((i) => (
            <circle key={i} className={`crumb c${i}`} cx={60 + i * 4} cy="84" r="1.8" />
          ))}
        </g>
        <g className="flying-leaves">
          {[0, 1, 2].map((i) => (
            <path key={i} className={`fly-leaf l${i}`} d="M110 60c6 -8 14 -10 18 -8c-4 6 -10 8 -18 8z" />
          ))}
        </g>
      </svg>
    )
  if (stunt === 'juggle')
    return (
      <div className="props mid juggling" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <svg key={i} className={`jug j${i}`} viewBox="-8 -24 16 26" width="16" height="26">
            <Shoot />
          </svg>
        ))}
      </div>
    )
  return null
}

/** Over the head: goggles, marks, stars, the snot bubble, Zs, yawns and blushes. */
export function FrontProps({ stunt }: { stunt: StuntName | null }) {
  return (
    <>
      <svg className="props front face-fx" viewBox="0 0 132 172" style={{ left: 0, top: 0, width: 132, height: 172 }} aria-hidden="true">
        {/* sleep */}
        <ellipse className="yawn" cx="66" cy="77" rx="5" ry="7" />
        <ellipse className="yawn-tongue" cx="66" cy="81" rx="3" ry="2.2" />
        <circle className="snot" cx="72" cy="70" r="7" />
        <path className="snot-pop" d="M72 58v-5M82 66h5M80 60l4 -4M64 60l-4 -4" />
        <g className="blush">
          <ellipse cx="42" cy="73" rx="6" ry="3.2" />
          <ellipse cx="90" cy="73" rx="6" ry="3.2" />
        </g>
        {/* wake */}
        <path className="hair-lines" d="M50 -2l-4 -10M66 -4v-12M82 -2l4 -10" />
        {/* dizzy eyes */}
        <g className="swirls">
          <circle cx="52" cy="58" r="8" className="swirl-bg" />
          <circle cx="80" cy="58" r="8" className="swirl-bg" />
          <path d="M52 58m-1 0a1 1 0 1 1 2 0a3 3 0 1 1 -5 -1a5 5 0 1 1 9 1" className="swirl" />
          <path d="M80 58m-1 0a1 1 0 1 1 2 0a3 3 0 1 1 -5 -1a5 5 0 1 1 9 1" className="swirl" />
        </g>
        {/* rocket goggles */}
        {stunt === 'rocket' && (
          <g className="goggles">
            <path d="M16 56 H116" className="strap" />
            <circle cx="52" cy="57" r="10" className="lens" />
            <circle cx="80" cy="57" r="10" className="lens" />
            <path d="M62 57 H70" className="bridge" />
            <path d="M47 52 l4 -2 M75 52 l4 -2" className="glint" />
          </g>
        )}
        {/* the shoot that lands on Panda's head in the juggling act */}
        {stunt === 'juggle' && (
          <g className="head-shoot" transform="translate(66 6)">
            <Shoot h={26} w={7} />
          </g>
        )}
        {/* bonk / impact burst */}
        <path className="impact" d="M-4 80l-10 -6M-4 94h-12M-4 108l-10 6M136 80l10 -6M136 94h12M136 108l10 6" />
        {/* whoosh arcs for jumps and the flip */}
        <path className="flip-trail" d="M20 120 C0 40 40 -40 66 -50 C92 -40 132 40 112 120" />
      </svg>
      <div className="props front marks" aria-hidden="true">
        <span className="zz z1">z</span>
        <span className="zz z2">z</span>
        <span className="zz z3">Z</span>
        <span className="mumble">mm…</span>
        <span className="bang">!</span>
        <span className="count">
          <b>3</b>
          <b>2</b>
          <b>1</b>
        </span>
        <span className="tada">Ta-da!</span>
        <span className="bonk-word">bonk</span>
        <span className="sputter-word">pff…</span>
        <span className="stars">
          <i><Sym name="sprout" size={11} strokeWidth={2.4} /></i>
          <i><Sym name="win" size={11} strokeWidth={2.4} /></i>
          <i><Sym name="sprout" size={11} strokeWidth={2.4} /></i>
        </span>
        <span className="sparkles">
          {[0, 1, 2, 3, 4].map((i) => (
            <i key={i} className={`sp s${i}`}>
              <svg viewBox="-6 -6 12 12" width="12" height="12">
                <path d="M0 -6V6M-6 0H6M-3.5 -3.5l7 7M3.5 -3.5l-7 7" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </i>
          ))}
        </span>
        <span className="float-hearts">
          <i><Sym name="heart" size={12} strokeWidth={2.4} /></i>
          <i><Sym name="heart" size={10} strokeWidth={2.4} /></i>
        </span>
        <span className="sweat-drop"><Sym name="drop" size={11} /></span>
        <span className="dust">
          <i />
          <i />
          <i />
        </span>
      </div>
    </>
  )
}

// Copied from the Panda app (src/renderer/src/symbols/Symbol.tsx), plus a few site symbols
// at the end of the list, drawn on the same grid.
// Panda's own symbols. One stroke system: 24×24 grid, 2px rounded charcoal-marker strokes,
// open interiors, a clear silhouette at 16–24 px. They replace emoji everywhere in the app.
// Colour comes from `currentColor`, so they follow the cream and charcoal themes.

import type { ReactNode } from 'react'

const S: Record<string, ReactNode> = {
  // Two overlapping paper tiles with a paw mark
  games: (
    <>
      <rect x="3" y="7" width="11" height="13" rx="2" transform="rotate(-8 8.5 13.5)" />
      <rect x="9.5" y="4" width="11" height="13" rx="2" />
      <circle cx="15" cy="12.4" r="1.7" />
      <path d="M12.6 9.4v0M15 8.4v0M17.4 9.4v0" />
    </>
  ),
  // A bamboo shoot tucked under a folded tile
  bambooBluff: (
    <>
      <path d="M3.5 13.5 12 9l8.5 4.5L12 18z" />
      <path d="M12 9v3.2" />
      <path d="M8.5 11.2V4.5M8.5 7.5h0" />
      <path d="M8.5 6c1.8-.4 2.8-1.4 3-3" />
      <path d="M8.5 6.2c-1.4-.5-2.2-1.4-2.4-2.6" />
    </>
  ),
  // A paw stamp with an offset second impression
  pawprint: (
    <>
      <ellipse cx="9" cy="15" rx="3" ry="2.6" />
      <path d="M5.4 10.8v0M8 9.3v0M10.8 9.5v0M12.7 11.4v0" />
      <ellipse cx="16.6" cy="9.6" rx="2.2" ry="1.9" strokeDasharray="2 2.2" />
      <path d="M14.6 6.3v0M16.6 5.4v0M18.7 6.2v0" />
    </>
  ),
  // An ink drop over a shallow cup
  inkCatch: (
    <>
      <path d="M12 3.2c1.8 2.6 3 4.2 3 5.6a3 3 0 0 1-6 0c0-1.4 1.2-3 3-5.6z" />
      <path d="M4.5 15.5h15l-1.6 4a1.5 1.5 0 0 1-1.4 1H7.5a1.5 1.5 0 0 1-1.4-1z" />
    </>
  ),
  // A rounded speech card with a short marker stroke
  chat: (
    <>
      <path d="M5 4.5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-4.5 3.5V16.5H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z" />
      <path d="M7.5 10.5h7" />
    </>
  ),
  // A small mic capsule between two ink arcs
  listening: (
    <>
      <rect x="9.5" y="5" width="5" height="9" rx="2.5" />
      <path d="M12 14v4M9.5 18.5h5" />
      <path d="M5.5 7.5a7 7 0 0 0 0 7M18.5 7.5a7 7 0 0 1 0 7" />
    </>
  ),
  // Three staggered ink dots
  thinking: (
    <>
      <circle cx="6" cy="15" r="1.8" />
      <circle cx="12" cy="11.5" r="1.8" />
      <circle cx="18" cy="8" r="1.8" />
    </>
  ),
  // A small bell with a ring stroke
  soundOn: (
    <>
      <path d="M7 15.5V11a5 5 0 0 1 10 0v4.5l1.5 1.5h-13z" />
      <path d="M10.5 19.5a1.6 1.6 0 0 0 3 0" />
      <path d="M19.5 6.5a5 5 0 0 1 1 3M4.5 6.5a5 5 0 0 0-1 3" />
    </>
  ),
  // The bell with an angled ink slash
  muted: (
    <>
      <path d="M7 15.5V11a5 5 0 0 1 10 0v4.5l1.5 1.5h-13z" />
      <path d="M10.5 19.5a1.6 1.6 0 0 0 3 0" />
      <path d="M4 4.5 20 20" />
    </>
  ),
  // A bamboo sprout: success, done, win
  win: (
    <>
      <path d="M12 21v-9.5" />
      <path d="M12 15.5h0" />
      <path d="M12 11.5c0-3.6 2.4-6.2 6.5-6.5-.2 4-2.8 6.4-6.5 6.5z" />
      <path d="M12 13.5c-.2-2.9-2.2-4.8-5.5-5 .2 3 2.2 4.9 5.5 5z" />
    </>
  ),
  // A broken ink ring: a miss, an error
  miss: (
    <>
      <path d="M15.5 4.8A8 8 0 0 1 19.8 13" />
      <path d="M18.7 16.6A8 8 0 0 1 6.2 18.4" />
      <path d="M4.3 14.6A8 8 0 0 1 11 4.1" />
    </>
  ),
  // Stamps for Pawprint Pattern
  paw: (
    <>
      <ellipse cx="12" cy="15" rx="4" ry="3.4" />
      <circle cx="6.6" cy="9.8" r="1.6" />
      <circle cx="10" cy="6.8" r="1.6" />
      <circle cx="14" cy="6.8" r="1.6" />
      <circle cx="17.4" cy="9.8" r="1.6" />
    </>
  ),
  sprout: (
    <>
      <path d="M12 21v-9" />
      <path d="M12 12c0-3.4 2.2-5.8 6-6-.2 3.8-2.6 6-6 6z" />
      <path d="M12 14c-.2-2.8-2-4.6-5-4.8.2 2.8 2 4.6 5 4.8z" />
      <path d="M8 21h8" />
    </>
  ),
  crescent: <path d="M15.5 4a8 8 0 1 0 4.5 13.5A6.5 6.5 0 0 1 15.5 4z" />,
  tuft: (
    <>
      <path d="M6 19c1-5 3.5-9 7.5-13 0 3 1.5 4.5 4 5-2.5 1-4 3.5-4.5 8" />
      <path d="M10.5 19c.5-3 1.6-5.4 3.4-7.4" />
    </>
  ),
  // Ink Catch drop owners
  brush: (
    <>
      <path d="M14.5 4.5 19.5 9.5 11 18l-5-5z" />
      <path d="M6 13c-2 .5-3 2-3 4.5V20h2.5C8 20 9.5 19 10 17" />
    </>
  ),
  // Rock paper scissors
  rock: <path d="M6 16.5c-1.6-2.4-1-6 1.6-8 2.4-1.8 6-2 8.6-.4 2.6 1.6 3.6 4.8 2.4 7.6-1 2.4-3.6 3.8-6.6 3.8-2.6 0-4.8-1.2-6-3z" />,
  paper: (
    <>
      <path d="M6 3.5h8.5L18 7v13.5H6z" />
      <path d="M14.5 3.5V7H18M9 11h6M9 14.5h6" />
    </>
  ),
  scissors: (
    <>
      <circle cx="6.5" cy="17" r="2.6" />
      <circle cx="13.5" cy="18.5" r="2.6" />
      <path d="M8.4 15.2 19 4.5M12 16 8.5 6" />
    </>
  ),
  // Navigation and small actions
  back: <path d="M14.5 5.5 8 12l6.5 6.5" />,
  forward: <path d="M9.5 5.5 16 12l-6.5 6.5" />,
  external: (
    <>
      <path d="M13.5 4.5h6v6M19.5 4.5l-8 8" />
      <path d="M17 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 4 18.5v-10A1.5 1.5 0 0 1 5.5 7H10" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  play: <path d="M8 5.5v13l10-6.5z" />,
  pause: <path d="M8.5 5.5v13M15.5 5.5v13" />,
  restart: (
    <>
      <path d="M5 12a7 7 0 1 0 2-4.9" />
      <path d="M5 4v4.5h4.5" />
    </>
  ),
  // Reaction marks around the desktop character
  note: (
    <>
      <path d="M9 17V6l9-2v11" />
      <circle cx="7" cy="17" r="2" />
      <circle cx="16" cy="15" r="2" />
    </>
  ),
  drop: <path d="M12 4c2.2 3 3.6 5 3.6 6.8a3.6 3.6 0 0 1-7.2 0C8.4 9 9.8 7 12 4z" />,
  heart: <path d="M12 19s-7-4.3-7-9.2A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 7 1.8C19 14.7 12 19 12 19z" />,
  // --- site symbols ---
  download: (
    <>
      <path d="M12 4.5v10.5" />
      <path d="M7.5 10.8 12 15.2l4.5-4.4" />
      <path d="M5 18.5h14" />
    </>
  ),
  check: <path d="M5.5 12.5 10 17l8.5-9.5" />,
  clock: (
    <>
      <circle cx="12" cy="12.5" r="7.5" />
      <path d="M12 8.5v4.2l2.8 1.8" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.8 18.5 6.5v5c0 4-2.8 7-6.5 8.7-3.7-1.7-6.5-4.7-6.5-8.7v-5z" />
      <path d="M9.3 12.2 11.3 14.2l3.6-4" />
    </>
  ),
  monitor: (
    <>
      <rect x="3.5" y="4.5" width="17" height="11.5" rx="2" />
      <path d="M9 20h6M12 16v4" />
    </>
  ),
  phone: (
    <>
      <rect x="7" y="2.5" width="10" height="19" rx="2.4" />
      <path d="M10.5 5h3M11 18.5h2" />
    </>
  ),
  laptop: (
    <>
      <rect x="5" y="5.5" width="14" height="9.5" rx="1.6" />
      <path d="M3 18.5h18" />
    </>
  ),
  terminal: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M7.5 9.5 10.5 12l-3 2.5M12.5 15h4" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
    </>
  ),
  code: <path d="M9 7 4 12l5 5M15 7l5 5-5 5" />,
  flag: (
    <>
      <path d="M6 20.5V4" />
      <path d="M6 4.5h10.5l-2 3.5 2 3.5H6" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 11v5.5M12 7.8v0" />
    </>
  )
}

export type SymbolName = keyof typeof S

export const SYMBOL_NAMES = Object.keys(S) as SymbolName[]

/**
 * A Panda symbol. Decorative by default (hidden from screen readers); pass `label`
 * when the symbol itself carries meaning that isn't written next to it.
 */
export function Sym({ name, size = 18, label, className = '', strokeWidth = 2 }: { name: SymbolName; size?: number; label?: string; className?: string; strokeWidth?: number }) {
  return (
    <svg
      className={`sym sym-${name} ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {S[name]}
    </svg>
  )
}

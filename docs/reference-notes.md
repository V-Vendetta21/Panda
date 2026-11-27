# Reference notes

Panda's behaviour, art, motion and UI are original. These are the references it was designed
against, and what was taken from each.

## Capri (desktop perching and memory)

Sources read: the public README, `app/Ledges.cs`, `cross/Perches.cs`, `docs/HER_MEMORY.md` and
`LICENSE.md` of [lachydotmcg/capri-desktop](https://github.com/lachydotmcg/capri-desktop).

**Licence.** Capri is under the PolyForm Noncommercial 1.0.0 licence, with a required notice that
anyone using its code, art, animations or other assets must credit the project. Panda therefore
uses **none** of Capri's code, art, animations or text. What follows are behaviours observed in the
reference and re-designed from scratch.

| Capri behaviour (observed) | Panda's own design |
| --- | --- |
| Front-to-back window enumeration; skips cloaked, tool, transparent and shell windows; uses DWM's extended frame bounds | `src/main/geometry/win32.ts`: the same Win32 facts (they're how Windows works), with Panda's own filters, plus Electron's per-monitor `screenToDipRect` so every rectangle is in DIPs |
| A ledge is a window's top edge minus what windows in front of it cover; screen bottoms are floor ledges | `src/shared/perch.ts` `computeLedges`, with its own thresholds (160×80 minimum window, 48 px minimum span) and tests |
| Drop onto the nearest ledge below | `findLanding`: the first ledge at or below the seat with headroom for the whole character, a 28 px reach above, the floor as fallback |
| A 1-second cached scan | Panda scans only on drop and once a second while perched (cover check); following queries the one perched window, adaptively (30/s while it moves, 4/s when still) |
| Legs over the edge when perched | Panda's own chibi body: seat line at 132/172 of the character height, legs that swing out of step |
| Memory: things you told her to remember, editable, forgettable | Panda saves only on an explicit "remember …", refuses secrets, edits and forgets per entry, and keeps chat history separate |

## HeyClicky (voice invocation)

From the public site: a hotkey summons it, "hold the shortcut, ask out loud", and it "stays out of
the way until you need it". The demo videos are listed by filename only and weren't watchable here.
Panda takes: push-to-talk from a held shortcut, a compact listening state that appears only once
the microphone is really capturing, and an overlay that never activates itself until summoned. The
island's paper-sticker shape, layout and animation are Panda's own.

## Layerwake and Motion Primitives

Vendored and adapted, with sources and licences, in `src/renderer/src/vendor/`. The README lists
where each component is mounted.

# Reference notes: HeyClicky

A short look at HeyClicky's public site (heyclicky.com and its /for-mac page) for interaction ideas,
before building Panda. Panda borrows ideas only; it shares no code, art, or copy.

**How it was studied.** The brief asked for the *Reverse Engineer Anything* skill. It was loaded,
but its analysis tools weren't connected in this session, and the target was a public marketing
page rather than a shipped binary or package. So the study was a plain read of the public pages.
The demo videos are only listed by filename on the page and couldn't be watched, so nothing below
describes their motion.

## What the page actually says

- **Summon:** "press the hotkey", and on Mac "hold the shortcut, ask out loud". The key itself isn't named.
- **Presence:** on Mac it "lives in your mac's notch … it stays out of the way until you need it."
- **Privacy:** the screen is only seen "when you press the hotkey".
- **Platforms:** macOS 14.2+ and Windows 10/11.
- Not described: how the panel enters, focus behaviour, or how it's dismissed.

## Ideas Panda takes from this

1. **One global hotkey is the main way in**, and nothing happens until you press it. Panda uses
   `Ctrl+Shift+Space` and tells you plainly if another app already has it.
2. **Stay out of the way until called.** Panda's idle buddy doesn't take focus (its window is
   non-activating), it lets clicks through its transparent edges, and it never pops up on its own.
3. **Anchor the panel to the character, not the cursor**, so it always opens in the same place.
   The panel opens beside the buddy, bottoms aligned, on the side facing the middle of the screen.
4. **Typing goes straight in.** The hotkey puts the caret in the note box; Esc or clicking
   elsewhere puts the panel away. The draft is kept either way.

These are design choices for Panda, not claims about how HeyClicky behaves beyond what's quoted above.

// Highlights for the current release; the full notes live on the GitHub release
// (docs/release-notes/<tag>.md in the repo).
export const RELEASE_HIGHLIGHTS: { title: string; items: string[] }[] = [
  {
    title: 'New',
    items: [
      'Surprise me: right-click Panda for a backflip, a bamboo snack, a rocket ride, a panda roll or a juggling act.',
      'Naps: left alone, Panda dozes off. A click wakes it with a start; a pat gets a sleepy smile.',
      'Three small games in Panda Island: Bamboo Bluff, Pawprint Pattern and Ink Catch.',
      'Chat through Claude, OpenAI, Groq or any OpenAI-compatible server, each with its own key. Local only by default.',
      'macOS builds made and checked on Macs, for Apple Silicon and Intel (not notarized yet).',
      'A first preview of Panda for Android: the Island, timers with notifications, the three games and the Notebook.'
    ]
  },
  {
    title: 'Fixed on Linux',
    items: [
      'Typing into the open Island under X11 window managers.',
      'No spell-check dictionary download at startup: Panda makes no network requests you didn’t ask for.',
      'Wayland sessions run Panda through XWayland, so the Island sits at the top of the screen.',
      'A .deb package for Ubuntu and Debian: no FUSE needed, with a menu entry.'
    ]
  }
]

// Understand what the user typed or said. The same parser serves typing, voice
// transcripts and island tiles, so every path ends in the same validated actions.

export type Intent =
  | { kind: 'timer.start'; ms: number; label: string }
  | { kind: 'timer.pause' }
  | { kind: 'timer.resume' }
  | { kind: 'timer.cancel' }
  | { kind: 'timer.status' }
  | { kind: 'memory.add'; text: string }
  | { kind: 'memory.list' }
  | { kind: 'memory.forget'; query: string }
  | { kind: 'app.open'; name: string }
  | { kind: 'rps' }
  | { kind: 'note'; text: string }
  | { kind: 'smalltalk'; topic: SmallTalk }
  | { kind: 'chat'; text: string }

export type SmallTalk = 'hello' | 'thanks' | 'how' | 'who' | 'help' | 'bye' | 'joke'

const UNITS: Record<string, number> = {
  s: 1000,
  sec: 1000,
  secs: 1000,
  second: 1000,
  seconds: 1000,
  m: 60_000,
  min: 60_000,
  mins: 60_000,
  minute: 60_000,
  minutes: 60_000,
  h: 3_600_000,
  hr: 3_600_000,
  hrs: 3_600_000,
  hour: 3_600_000,
  hours: 3_600_000
}

const SMALL: Record<string, number> = {
  zero: 0, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90
}

/** "twenty five" → "25", "a half" stays for the caller, digits pass through. */
export function wordsToNumbers(text: string): string {
  return text.replace(
    /\b(twenty|thirty|forty|fifty|sixty|ninety|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)(?:[\s-]+(one|two|three|four|five|six|seven|eight|nine))?\b/gi,
    (_m, tens: string, ones?: string) => String(SMALL[tens.toLowerCase()] + (ones ? SMALL[ones.toLowerCase()] : 0))
  )
}

/**
 * Find a duration in text: "20 minutes", "20-minute", "1h 30m", "an hour and a half",
 * "90 sec", "half an hour". Returns milliseconds, or null.
 */
export function parseDuration(input: string): number | null {
  let text = wordsToNumbers(input.toLowerCase()).replace(/(\d)-(?=[a-z])/g, '$1 ')
  let ms = 0
  let found = false
  if (/\bhalf an? hour\b/.test(text)) {
    ms += 30 * 60_000
    found = true
    text = text.replace(/\bhalf an? hour\b/, '')
  }
  const re = /\b(\d+(?:\.\d+)?|an?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b(\s+and\s+a\s+half)?/g
  for (const m of text.matchAll(re)) {
    const n = m[1] === 'a' || m[1] === 'an' ? 1 : parseFloat(m[1])
    const unit = UNITS[m[2]]
    if (!unit || !Number.isFinite(n)) continue
    ms += n * unit + (m[3] ? unit / 2 : 0)
    found = true
  }
  // "1:30" as minutes:seconds when someone says "timer 1:30"
  if (!found) {
    const clock = text.match(/\b(\d{1,2}):(\d{2})\b/)
    if (clock) {
      ms = (parseInt(clock[1], 10) * 60 + parseInt(clock[2], 10)) * 1000
      found = true
    }
  }
  return found && ms > 0 ? Math.round(ms) : null
}

function clean(t: string): string {
  return t.replace(/\s+/g, ' ').trim()
}

/** Strip a polite or wake-word prefix: "hey panda, please …" → "…". */
function stripPreamble(t: string): string {
  return t
    .replace(/^(hey|hi|ok|okay|yo)\s+panda[,.!]?\s*/i, '')
    .replace(/^panda[,.!:]?\s+/i, '')
    .replace(/^(can you|could you|would you|will you|please|pls)\s+/i, '')
    .replace(/^please\s+/i, '')
    .trim()
}

export function parseIntent(raw: string): Intent {
  const original = clean(raw)
  const t = stripPreamble(original).replace(/[.!?]+$/, '')
  const lower = t.toLowerCase()

  // ---- timers
  if (/\btimer\b|\bremind me in\b|\bcount ?down\b|\bpomodoro\b/.test(lower)) {
    if (/\b(pause|hold|freeze)\b/.test(lower)) return { kind: 'timer.pause' }
    if (/\b(resume|continue|unpause|restart)\b/.test(lower)) return { kind: 'timer.resume' }
    if (/\b(cancel|stop|kill|clear|end|delete|remove)\b/.test(lower)) return { kind: 'timer.cancel' }
    if (/\b(how (much|long)|left|remaining|status)\b/.test(lower)) return { kind: 'timer.status' }
    const ms = /\bpomodoro\b/.test(lower) && !parseDuration(lower) ? 25 * 60_000 : parseDuration(lower)
    if (ms) {
      const label = timerLabel(t)
      return { kind: 'timer.start', ms, label }
    }
    return { kind: 'timer.status' }
  }
  if (/^(pause|resume|cancel)( it)?$/.test(lower)) {
    return { kind: lower.startsWith('pause') ? 'timer.pause' : lower.startsWith('resume') ? 'timer.resume' : 'timer.cancel' }
  }
  if (/\bhow (much|long)( time)? (is )?left\b/.test(lower)) return { kind: 'timer.status' }

  // ---- memory
  const rememberAt = lower.search(/\bremember\b/)
  if (rememberAt === 0 || /^(note to self|don'?t forget)\b/.test(lower)) {
    if (/^remember\?*$/.test(lower) || /^what do you remember\b/.test(lower)) return { kind: 'memory.list' }
    const rest = t.replace(/^(please\s+)?(remember|note to self|don'?t forget)\s*(that|this|:)?\s*/i, '')
    if (rest) return { kind: 'memory.add', text: rest.replace(/^i\b/i, 'I') }
  }
  if (/\bwhat do you (remember|know) about me\b|\bshow (me )?(your )?memor(y|ies)\b|^what do you remember\b/.test(lower)) {
    return { kind: 'memory.list' }
  }
  const forget = t.match(/^forget (?:that |about |the )?(.+)$/i)
  if (forget && !/^forget it$/i.test(t)) return { kind: 'memory.forget', query: forget[1] }

  // ---- notebook
  const note = t.match(/^(?:note|jot(?: down)?|write down)\s*[:-]?\s+(.+)$/is)
  if (note) return { kind: 'note', text: note[1] }

  // ---- apps
  const open = t.match(/^(?:open|launch|start|run)\s+(?:up\s+)?(?:my\s+|the\s+)?(.+?)(?:\s+app)?$/i)
  if (open && !/\btimer\b/i.test(open[1])) return { kind: 'app.open', name: open[1] }

  // ---- games
  if (/\brock[, ]+paper[, ]+scissors?\b|\brps\b|\bplay a game\b/.test(lower)) return { kind: 'rps' }

  // ---- small talk
  if (/^(hi|hello|hey|yo|hiya|good (morning|afternoon|evening))\b/.test(lower) && lower.split(' ').length <= 4) {
    return { kind: 'smalltalk', topic: 'hello' }
  }
  if (/^(thanks|thank you|thx|cheers|ty)\b/.test(lower)) return { kind: 'smalltalk', topic: 'thanks' }
  if (/^how are you\b|^how'?s it going\b|^what'?s up\b/.test(lower)) return { kind: 'smalltalk', topic: 'how' }
  if (/^who are you\b|^what are you\b|^what'?s your name\b/.test(lower)) return { kind: 'smalltalk', topic: 'who' }
  if (/^(help|what can you do|commands)\b/.test(lower)) return { kind: 'smalltalk', topic: 'help' }
  if (/^(bye|goodbye|see you|good night|later)\b/.test(lower)) return { kind: 'smalltalk', topic: 'bye' }
  if (/\btell me a joke\b|^joke\b/.test(lower)) return { kind: 'smalltalk', topic: 'joke' }

  return { kind: 'chat', text: original }
}

/** "20 minute tea timer" → "tea"; "timer for laundry 40 min" → "laundry". */
function timerLabel(t: string): string {
  const m = t.match(/\b(?:for|called|named|labelled|labeled)\s+(?:the\s+|my\s+)?([a-z][a-z\s']{1,30}?)(?=\s+(?:\d|for|in)|$)/i)
  if (m && !/^(\d|an?\s|one|two|half)/i.test(m[1]) && !/(minute|hour|second)s?$/i.test(m[1].trim())) return clean(m[1])
  const before = t.match(/(?:minute|hour|second|min|hr|sec)s?\s+([a-z][a-z']{1,20})\s+timer\b/i)
  if (before && !/^(long|timer)$/i.test(before[1])) return before[1]
  return ''
}

// ---------------------------------------------------------------- local replies

const LINES: Record<SmallTalk, string[]> = {
  hello: ['Hey. I’m here.', 'Hello. Still a panda.', 'Hi. What are we doing?'],
  thanks: ['Anytime.', 'Sure.', 'No problem. Back to it.'],
  how: ['Fine. Sitting on a window, mostly.', 'Can’t complain. Well, I could.', 'Good. Bamboo levels nominal.'],
  who: [
    'Panda. I sit on your windows and keep track of things.',
    'I’m Panda. Timers, notes, things to remember. And some sitting.'
  ],
  help: [
    'Try “20 minute timer”, “remember that the demo is Friday”, “note: check the logs”, “open VS Code”, or “rock paper scissors”.'
  ],
  bye: ['Later.', 'I’ll be here. Probably on a window.'],
  joke: ['I tried to be a polar bear once. Couldn’t commit to the colour scheme.', 'Why do pandas like old movies? They’re in black and white.']
}

export function localReply(topic: SmallTalk, pick = Math.random()): string {
  const lines = LINES[topic]
  return lines[Math.floor(pick * lines.length) % lines.length]
}

export const OFFLINE_FALLBACK =
  'I only do timers, memory, notes and apps on my own. For open-ended questions, connect a chat provider in Settings, under Voice and chat.'

// The "See Panda" sequence without scroll-linked motion: used with Reduced Motion and while
// the animated version loads. Same steps, real screenshots, nothing moves.
import { DesktopPreview } from './DesktopPreview.tsx'
import { STORY_STEPS } from './story-steps.ts'

const ISLANDS = [
  null,
  <img key="pill" className="glow" src="./shots/island-pill.png" width={226} height={62} alt="Panda Island, idle" />,
  <img key="chat" src="./shots/island-timer-chat.png" width={342} height={452} alt="Panda Island open: “set a 20 minute timer”, and Panda’s reply" />,
  <img key="count" src="./shots/island-countdown.png" width={246} height={62} alt="Panda Island folded into a 19:57 countdown" />
]

export function StaticStory() {
  return (
    <ol className="story-static">
      {STORY_STEPS.map((s, i) => (
        <li key={s.title} className="story-card">
          <DesktopPreview label="" island={ISLANDS[i] ?? undefined} />
          <div>
            <span className="step-num">{i + 1}</span>
            <h3>{s.title}</h3>
            <p>{s.body}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}

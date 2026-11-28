// The real Stickified Panda from the app: its cleaned head art on the same small marker body
// (paths copied from the app's character window). Drawn in a 132 × 172 box; the seat line
// is at y = 132, so the legs hang over whatever edge Panda sits on.
import headSrc from '../assets/panda-head.png'

export type PandaPose = 'perched' | 'falling' | 'landing' | 'idle' | 'wave'

export function PandaCharacter({ pose = 'perched', className = '' }: { pose?: PandaPose; className?: string }) {
  return (
    <div className={`panda ${className}`} data-pose={pose} aria-hidden="true">
      <svg className="panda-body" viewBox="0 0 132 172" width="132" height="172">
        <g className="leg leg-l">
          <path d="M44 122 C42 140 42 152 46 160 C50 167 62 166 63 158 C64 148 62 134 60 122 Z" />
          <ellipse className="pad" cx="53" cy="160" rx="6" ry="3.5" />
        </g>
        <g className="leg leg-r">
          <path d="M72 122 C70 134 68 148 69 158 C70 166 82 167 86 160 C90 152 90 140 88 122 Z" />
          <ellipse className="pad" cx="79" cy="160" rx="6" ry="3.5" />
        </g>
        <path className="torso" d="M38 96 C30 108 31 128 44 134 C56 139 76 139 88 134 C101 128 102 108 94 96 Z" />
        <path className="belly" d="M52 106 C48 116 50 126 58 129 C63 131 69 131 74 129 C82 126 84 116 80 106 Z" />
        <g className="arm arm-l">
          <path d="M42 98 C30 102 26 116 30 124 C34 131 44 128 46 120 C48 112 48 104 42 98 Z" />
        </g>
        <g className="arm arm-r">
          <path d="M90 98 C96 104 84 112 86 120 C88 128 98 131 102 124 C106 116 102 102 90 98 Z" />
        </g>
      </svg>
      <img className="panda-head" src={headSrc} alt="" width={104} height={90} draggable={false} />
    </div>
  )
}

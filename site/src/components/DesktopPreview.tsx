// A demo desktop: an app window with Panda perched on its top edge and Panda Island at the
// top of the screen. The Island images are real app screenshots; the window is a stand-in.
// The scene is laid out on a fixed 960 × 600 canvas and scaled to fit its container.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { PandaCharacter, type PandaPose } from './PandaCharacter.tsx'

export const CANVAS = { w: 960, h: 600 }
/** Where things sit on the canvas. */
export const LAYOUT = {
  window: { x: 64, y: 290, w: 720, h: 300 },
  panda: { x: 104, y: 290 - 132 }, // seat line on the window's top edge (scaled about it)
  island: { y: 10 }
}

export function useCanvasScale<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [k, setK] = useState(0.6)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setK(el.clientWidth / CANVAS.w)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, k }
}

export function AppWindow({ title = 'notes.md' }: { title?: string }) {
  const { x, y, w, h } = LAYOUT.window
  return (
    <div className="demo-window" style={{ left: x, top: y, width: w, height: h }} aria-hidden="true">
      <div className="demo-titlebar">
        <span className="demo-title">{title}</span>
        <span className="demo-controls">
          <i />
          <i />
          <i />
        </span>
      </div>
      <div className="demo-doc">
        <p className="h">Thursday</p>
        {[86, 72, 90, 64, 0, 78, 58, 84, 40].map((wpc, i) => (wpc ? <span key={i} className="line" style={{ width: `${wpc}%` }} /> : <span key={i} className="gap" />))}
      </div>
    </div>
  )
}

export function DesktopPreview({
  pose = 'perched',
  pandaStyle,
  island,
  label = 'Demo preview',
  children
}: {
  pose?: PandaPose
  pandaStyle?: React.CSSProperties
  island?: ReactNode
  label?: string
  children?: ReactNode
}) {
  const { ref, k } = useCanvasScale<HTMLDivElement>()
  return (
    <div className="desktop" ref={ref} style={{ aspectRatio: `${CANVAS.w} / ${CANVAS.h}` }}>
      <div className="desktop-canvas" style={{ width: CANVAS.w, height: CANVAS.h, transform: `scale(${k})` }}>
        <AppWindow />
        <div className="desktop-panda" style={{ left: LAYOUT.panda.x, top: LAYOUT.panda.y, ...pandaStyle }}>
          <PandaCharacter pose={pose} />
        </div>
        <div className="desktop-island" style={{ top: LAYOUT.island.y }}>
          {island ?? <img src="./shots/island-pill.png" width={226} height={62} alt="Panda Island, idle: a small pill at the top of the screen" />}
        </div>
        {children}
      </div>
      {label && <span className="demo-chip">{label}</span>}
    </div>
  )
}

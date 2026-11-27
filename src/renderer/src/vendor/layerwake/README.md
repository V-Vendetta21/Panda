# Layerwake motion components (vendored)

Source: https://github.com/V-Vendetta21/layerwake, `components/motion`, commit
a50448f1865ac74023ac5c3fb24935786f157406. CSS files and `shared/` helpers are copied
unchanged (only the `'use client'` directive removed). Component `.tsx` files are adapted
for Panda; each says what changed at the top. `--mg-*` custom properties are mapped to
Panda's design tokens in `../../styles/tokens.css`.

| Component | Mounted in Panda |
| --- | --- |
| WaveformEqualizer | Island listening state, bubble listening state (real mic levels); Settings → Island preview (labelled simulated levels) |
| ProgressRing | Island timer tile and pill, bubble timer |
| ChatTypingRelay | Island chat tile, bubble conversation |
| ToastStack | Island panel and bubble (saved memories, timer done, recoverable errors) |
| DragReorderList | Settings → Island → Contents (tile order) |
| circle-reveal (`revealCircle`) | Settings → Island preview, cream/charcoal switch |

# Motion Primitives (vendored, adapted)

Source: https://github.com/ibelick/motion-primitives (`components/core`), commit
120f64f6ca60348e251f929e9c81f11ccbe45eda, MIT licence (see LICENSE.md). Installed
runtime: `motion` 14.13 (`motion/react`). Tailwind classes were replaced with plain
class names styled by Panda's CSS; `react-use-measure` was replaced with a small
ResizeObserver hook. Each file says what else changed.

| Component | Mounted in Panda |
| --- | --- |
| MorphingPopover | Panda Island shell: the pill morphs into the composer panel around the top-centre anchor |
| AnimatedBackground | Settings tab list (selected tab highlight) |
| AnimatedGroup | Island quick-action tiles (staged entrance) |
| SlidingNumber | Countdown digits in the island and bubble (static text in Reduced mode) |

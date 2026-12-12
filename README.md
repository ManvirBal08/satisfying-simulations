# Physics Rules Compilation (Remotion)

Deterministic 2D "rule" simulations, pre-baked at 240 Hz and rendered at 60 fps
(1080x1920). 16 clips x 30 s (1800 frames) = one 8:00 `Compilation`.

```bash
npm install
npm run sfx      # synthesise public/sfx/*.wav
npm run bake     # physics → public/baked/<clip>/frames.json + events.json (~20 s)
npm run dev      # Remotion Studio
npm run render   # out/compilation.mp4
```

Bake options: `--only id1,id2`, `--rule polygonMorph`, `--no-tune`.

## Rules (`src/simulations/`)

| Rule | File | Tuned "pace" parameter |
|---|---|---|
| #1 Every bounce shrinks the circle | `shrinkingCircle.ts` | `shrinkPerBounce` |
| #2 Crushed or escaped → splits into 3 | `splitterCrusher.ts` | `armOuter` |
| #3 Every bounce adds a side (3/4 → 48) | `polygonMorph.ts` | `gravity` |
| #4 Rays meet at a focus → 4 more launch | `ellipseFocus.ts` | `speedGrowth` |
| #5 Circles grow until they touch, then freeze | `circlePacking.ts` | `spawnRate` |
| #6 Lap → faster, end hit → split in two | `spiralTrack.ts` | `lapBoost` |

`bake.ts` grid-searches each clip's pace parameter (coarse + fine pass) so the
rule's natural end lands at ~22–26 s; set the parameter in `src/clips.ts` to pin it.

## Keeping high entity counts fast
- Per-rule caps (`maxBalls`, `maxRays`, `maxCircles`) plus a global `MAX_BODIES_PER_FRAME`.
- Circle packing: spatial hash grid for touch tests; frozen circles are written once
  to `FramesFile.persistent` and each frame stores only `persistentCount`.
- Audio: events are frame-quantised, highest priority wins per frame, notes ≥ 4
  frames apart, effects debounced, ≤ 360 `<Audio>` tags per clip.
- Tuning runs headless (no snapshots) and abandons candidates that can't beat the best.

## Adding a clip
Add an entry to `CLIPS` in `src/clips.ts`, then `npm run bake -- --only <id>`.
It shows up in the Studio under its rule's folder and in the compilation.

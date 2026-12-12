# Physics Rules Compilation (Remotion)

Deterministic 2D "rule" simulations, pre-baked at 240 Hz and rendered at 60 fps
(1080x1920). Every clip in `src/clips.ts` is its own composition; the 16 listed in
`COMPILATION_ORDER` (16 x 30 s = 8:00) make up the `Compilation`.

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
| 01 Contraction – each wall impact tightens the ring | `shrinkingCircle.ts` | `shrinkPerBounce` |
| 02 Fission – pinched or slipped out, it becomes three | `splitterCrusher.ts` | `armOuter` |
| 03 Vertex Morph – each wall impact adds a vertex (3/4 → 48) | `polygonMorph.ts` | `gravity` |
| 04 Focal Echo – rays reunite at a focus, four more join | `ellipseFocus.ts` | `speedGrowth` |
| 05 Contact Lock – discs expand until contact, then lock | `circlePacking.ts` | `spawnRate` |
| 06 Spiral Run – every lap adds speed, endpoints spawn twins | `spiralTrack.ts` | `lapBoost` |
| 07 Beam Cut – touch the rotating beam, get cut in two | `lightsaberSlice.ts` | `sliceCooldown` |
| 08 Press Cycle – each press stroke splits what it strikes | `hydraulicPress.ts` | `pressPeriod` |
| 09 Slingshot – every close pass to a gravity node shifts colour | `gravityOrbital.ts` | `gravityStrength` |

## Look & feel (`src/components/theme.ts`)
Midnight background `#07090E` with a soft radial lift behind the arena; bodies are
mapped onto a mint → cyan → ice → violet palette (baked hues are abstract, so the
palette can change without re-baking); amber marks state changes (finish badge,
finished arena). Fonts are Space Grotesk and JetBrains Mono, self-hosted in
`public/fonts/` (SIL OFL 1.1) so renders work offline.

`bake.ts` grid-searches each clip's pace parameter (coarse + fine pass) so the
rule's natural end lands at ~22–26 s; set the parameter in `src/clips.ts` to pin it.

## Keeping high entity counts fast
- Per-rule caps (`maxBalls`, `maxRays`, `maxCircles`) plus a global `MAX_BODIES_PER_FRAME`.
- Crowded rules (press, orbital) resolve ball-vs-ball contacts with a uniform-grid
  broad-phase (`collideAllBodies` in `src/simulations/common.ts`).
- Lightsaber pieces carry a per-ball slice cooldown; balls too small to cut, or
  anything past the cap, are deflected instead of split.
- Circle packing: spatial hash grid for touch tests; frozen circles are written once
  to `FramesFile.persistent` and each frame stores only `persistentCount`.
- Audio: events are frame-quantised, highest priority wins per frame, notes ≥ 4
  frames apart, effects debounced, ≤ 360 `<Audio>` tags per clip.
- Tuning runs headless (no snapshots) and abandons candidates that can't beat the best.

## Adding a clip
Add an entry to `CLIPS` in `src/clips.ts`, then `npm run bake -- --only <id>`.
It shows up in the Studio under its rule's folder; add its id to
`COMPILATION_ORDER` to put it in the compilation.

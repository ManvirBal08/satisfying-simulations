# Physics Rules Compilation (Remotion)

Deterministic 2D "rule" simulations, pre-baked at 240 Hz and rendered at 60 fps
(1920x1080, 16:9). Every clip in `src/clips.ts` is its own composition; the 16 listed in
`COMPILATION_ORDER` (16 x 30 s = 8:00) make up the `Compilation`.

```bash
npm install
npm run sfx      # synthesise public/sfx/*.wav
npm run bake     # physics → public/baked/<clip>/frames.json + events.json (~30 s)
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
| 07 Beam Cut – every slice splits the orb in two | `lightsaberSlice.ts` | `sliceCooldown` |
| 08 Press Cycle – crushed balls burst into three sparks | `hydraulicPress.ts` | `pressPeriod` |
| 09 Slingshot – every close pass to a gravity node shifts colour | `gravityOrbital.ts` | `gravityStrength` |
| 10 Mitosis – every cell divides until the dish is full (1 → 256) | `cellMitosis.ts` | `divisionPeriod` |
| 11 Twin Wells – a binary pair of gravity wells bends every path | `gravityWells.ts` | `gravityStrength` |
| 12 Reveal – one orb carves a dark matte off a hidden rainbow canvas | `paintReveal.ts` | `orbSpeed` |

`gravityWells.ts` reuses the Slingshot integrator in its binary-node mode
(`binaryRadius > 0`), with collisionless orbs and pass-through cores so the swarm
never settles into the wells.

## Look & feel
- 16:9 landscape, 1920x1080 at 60 fps. Simulations run in a fixed world; the
  renderer scales it by `ARENA_VIEW_SCALE` (0.88) under the headline.
- Rich dark background `#07080C`, a single one-line headline per rule (white lead +
  accent punch), no HUD overlay.
- Per-clip palettes (`src/components/palettes.ts`): `ember`, `gold`, `crimson`,
  `emerald`, `magenta`, `violet`, `sunset`, `aurora`, `citrus`, `glacier`, `neon`
  (red beam, amber/white orbs), `foundry` (orange → gold sparks), `coral`, `royal`
  (violet/gold) and `prism` (full rainbow). Each sets
  body, arena, trail and accent colours; pick one per clip with `palette` in
  `src/clips.ts`. Palettes apply at render time, so changing one never needs a re-bake.
- Fonts: Space Grotesk + JetBrains Mono, self-hosted in `public/fonts/` (SIL OFL 1.1).

## Keeping high entity counts fast
- Per-rule caps (`maxBalls`, `maxRays`, `maxCircles`) plus a global `MAX_BODIES_PER_FRAME`.
- Crowded rules (press, orbital) resolve ball-vs-ball contacts with a uniform-grid
  broad-phase (`collideAllBodies` in `src/simulations/common.ts`).
- Lightsaber pieces carry a per-ball slice cooldown; balls too small to cut, or
  anything past the cap, are deflected instead of split.
- Circle packing: spatial hash grid for touch tests; frozen circles are written once
  to `FramesFile.persistent` and each frame stores only `persistentCount`.
- Mitosis: overdamped grid relaxation (`relaxOverlaps` in `common.ts`) and a hard
  `maxCells` cap (256).
- Paint reveal: the carved path is stored once as stamp circles in `persistent`
  (`persistentMode: 'revealMask'`). A stamp is only recorded if it uncovers part of
  the canvas that isn't revealed yet, so the stamp count (≤ `maxStamps`) is bounded
  by the canvas area, not by run time.
- Audio: events are frame-quantised, highest priority wins per frame, notes ≥ 4
  frames apart, effects debounced, ≤ 360 `<Audio>` tags per clip.
- Tuning runs headless (no snapshots) and abandons candidates that can't beat the best.

## Adding a clip
Add an entry to `CLIPS` in `src/clips.ts`, then `npm run bake -- --only <id>`.
It shows up in the Studio under its rule's folder; add its id to
`COMPILATION_ORDER` to put it in the compilation.

/**
 * Offline bake: runs every clip's physics at 240 Hz, snapshots it at 60 fps,
 * and writes public/baked/<clipId>/frames.json + events.json.
 *
 *   npm run bake                         # all clips
 *   npm run bake -- --only polygon-morph-a,spiral-track-b
 *   npm run bake -- --rule circlePacking
 *   npm run bake -- --no-tune            # use params as given
 *
 * Determinism: every simulation is seeded (mulberry32) and stepped with a
 * fixed dt, so the same manifest always produces byte-identical output.
 *
 * Auto-tuning: each rule exposes one "pace" parameter. Before baking, the
 * script grid-searches it (headless, no snapshots) so the rule's natural end
 * lands near a target second – the climax fits inside the 30 s clip.
 */
import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {CLIPS, type ClipSpec} from '../clips';
import {createCellMitosis} from '../simulations/cellMitosis';
import {createCirclePacking} from '../simulations/circlePacking';
import {createEllipseFocus} from '../simulations/ellipseFocus';
import {createGaltonBoard} from '../simulations/galtonBoard';
import {createGravityOrbital} from '../simulations/gravityOrbital';
import {createGravityWells} from '../simulations/gravityWells';
import {createHydraulicPress} from '../simulations/hydraulicPress';
import {createLightsaberSlice} from '../simulations/lightsaberSlice';
import {createMergeBalls} from '../simulations/mergeBalls';
import {createPaintReveal} from '../simulations/paintReveal';
import {createPendulumWave} from '../simulations/pendulumWave';
import {createPolygonMorph} from '../simulations/polygonMorph';
import {createRingEscape} from '../simulations/ringEscape';
import {createShrinkingCircle} from '../simulations/shrinkingCircle';
import {createSpiralTrack} from '../simulations/spiralTrack';
import {createSplitterCrusher} from '../simulations/splitterCrusher';
import {
  type AudioEvent,
  CLIP_FRAMES,
  CLIP_SECONDS,
  type EventsFile,
  type FrameSnapshot,
  type FramesFile,
  type RuleId,
  type SimEvent,
  SIM_HZ,
  type Simulation,
  SUBSTEPS_PER_FRAME,
  VIDEO_FPS,
} from './types';

// ---------------------------------------------------------------------------
// Rule registry
// ---------------------------------------------------------------------------

interface TuneSpec {
  param: string;
  min: number;
  max: number;
  scale: 'linear' | 'log';
  /** Desired `done` time in seconds. */
  target: number;
}

interface RuleEntry {
  create: (seed: number, params: Record<string, number>) => Simulation;
  tune: TuneSpec;
}

const RULES: Record<RuleId, RuleEntry> = {
  shrinkingCircle: {
    create: createShrinkingCircle,
    tune: {param: 'shrinkPerBounce', min: 0.3, max: 16, scale: 'log', target: 26},
  },
  splitterCrusher: {
    create: createSplitterCrusher,
    tune: {param: 'armOuter', min: 0.4, max: 0.92, scale: 'linear', target: 22},
  },
  polygonMorph: {
    create: createPolygonMorph,
    tune: {param: 'gravity', min: 120, max: 3200, scale: 'log', target: 25},
  },
  ellipseFocus: {
    create: createEllipseFocus,
    tune: {param: 'speedGrowth', min: 1.0, max: 1.16, scale: 'linear', target: 24},
  },
  circlePacking: {
    create: createCirclePacking,
    tune: {param: 'spawnRate', min: 0.4, max: 30, scale: 'log', target: 25},
  },
  spiralTrack: {
    create: createSpiralTrack,
    tune: {param: 'lapBoost', min: 1.0, max: 1.4, scale: 'linear', target: 24},
  },
  lightsaberSlice: {
    create: createLightsaberSlice,
    tune: {param: 'beamOmega', min: 0.3, max: 1.2, scale: 'log', target: 24},
  },
  hydraulicPress: {
    create: createHydraulicPress,
    tune: {param: 'pressPeriod', min: 0.6, max: 4.5, scale: 'linear', target: 23},
  },
  gravityOrbital: {
    create: createGravityOrbital,
    tune: {param: 'gravityStrength', min: 2e6, max: 2e8, scale: 'log', target: 24},
  },
  cellMitosis: {
    create: createCellMitosis,
    tune: {param: 'divisionPeriod', min: 1.2, max: 6, scale: 'log', target: 24},
  },
  gravityWells: {
    create: createGravityWells,
    tune: {param: 'gravityStrength', min: 2e6, max: 2e8, scale: 'log', target: 24},
  },
  paintReveal: {
    create: createPaintReveal,
    tune: {param: 'orbSpeed', min: 300, max: 6000, scale: 'log', target: 25},
  },
  pendulumWave: {
    create: createPendulumWave,
    tune: {param: 'cycleSeconds', min: 10, max: 29, scale: 'linear', target: 24},
  },
  galtonBoard: {
    create: createGaltonBoard,
    tune: {param: 'spawnRate', min: 3, max: 40, scale: 'log', target: 24},
  },
  mergeBalls: {
    create: createMergeBalls,
    tune: {param: 'speed', min: 15, max: 120, scale: 'log', target: 24},
  },
  ringEscape: {
    create: createRingEscape,
    tune: {param: 'speed', min: 150, max: 400, scale: 'log', target: 24},
  },
};

// ---------------------------------------------------------------------------
// Limits that keep high-entity clips fast and the output sane
// ---------------------------------------------------------------------------

/** Candidates evaluated by the tuner (each is one headless 30 s run). */
const TUNE_CANDIDATES = 28;
/** Extra candidates on each side of the coarse winner (fine pass). */
const TUNE_REFINE = 8;
/** Notes may play at most every N frames (60 fps → 15 notes/s). */
const NOTE_GAP_FRAMES = 4;
/** The same effect sfx may retrigger at most every N frames. */
const EFFECT_GAP_FRAMES = 6;
/** Hard ceiling on <Audio> tags per clip; Remotion mixes each one at render time. */
const MAX_EVENTS_PER_CLIP = 360;
/** Safety ceiling on bodies written per frame (sims enforce their own lower caps). */
const MAX_BODIES_PER_FRAME = 1500;

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------

/** Run headless until done or the clip ends. Returns the done time or Infinity. */
const timeToDone = (entry: RuleEntry, seed: number, params: Record<string, number>, giveUpAfter: number): number => {
  const sim = entry.create(seed, params);
  const maxSteps = Math.ceil(Math.min(giveUpAfter, CLIP_SECONDS) * SIM_HZ);
  for (let i = 0; i < maxSteps; i++) {
    sim.step();
    sim.drainEvents();
    if (sim.done) return sim.time;
  }
  return Infinity;
};

const tuneClip = (clip: ClipSpec, entry: RuleEntry): {value: number; doneAt: number} | null => {
  const spec = entry.tune;
  if (spec.param in clip.params) return null; // fixed by the manifest
  const target = clip.targetDoneSeconds ?? spec.target;
  let best = {value: spec.min, f: 0, doneAt: Infinity, err: Infinity};
  const valueAt = (f: number) =>
    spec.scale === 'log'
      ? spec.min * Math.pow(spec.max / spec.min, f)
      : spec.min + (spec.max - spec.min) * f;
  const evaluate = (f: number) => {
    const value = valueAt(Math.min(1, Math.max(0, f)));
    // Anything later than target + current best error can't win: stop early.
    const doneAt = timeToDone(entry, clip.seed, {...clip.params, [spec.param]: value}, target + best.err);
    const err = Math.abs(doneAt - target);
    if (err < best.err) best = {value, f, doneAt, err};
  };
  // Coarse pass over the whole range, then a fine pass around the winner.
  const step = 1 / (TUNE_CANDIDATES - 1);
  for (let i = 0; i < TUNE_CANDIDATES; i++) evaluate(i * step);
  const centre = best.f;
  for (let i = -TUNE_REFINE; i <= TUNE_REFINE; i++) {
    if (i !== 0) evaluate(centre + (i / TUNE_REFINE) * step);
  }
  return {value: best.value, doneAt: best.doneAt};
};

// ---------------------------------------------------------------------------
// Event quantisation & throttling
// ---------------------------------------------------------------------------

const toAudioEvents = (raw: SimEvent[]): AudioEvent[] => {
  // 1. Quantise: an event during the substeps leading up to frame f is heard on f.
  const byFrame = new Map<number, SimEvent>();
  for (const e of raw) {
    const frame = Math.min(CLIP_FRAMES - 1, Math.max(0, Math.ceil(e.t * VIDEO_FPS - 1e-9)));
    const prev = byFrame.get(frame);
    if (!prev || e.priority > prev.priority || (e.priority === prev.priority && e.volume > prev.volume)) {
      byFrame.set(frame, e);
    }
  }
  // 2. Throttle: space out notes, debounce repeated effects, always keep finales.
  const frames = [...byFrame.keys()].sort((a, b) => a - b);
  const out: AudioEvent[] = [];
  let lastAny = -Infinity;
  const lastBySfx = new Map<string, number>();
  for (const frame of frames) {
    const e = byFrame.get(frame)!;
    const isEffect = !e.sfx.startsWith('note_');
    const essential = e.priority >= 10;
    if (!essential) {
      if (out.length >= MAX_EVENTS_PER_CLIP) continue;
      if (isEffect) {
        if (frame - (lastBySfx.get(e.sfx) ?? -Infinity) < EFFECT_GAP_FRAMES) continue;
      } else if (frame - lastAny < NOTE_GAP_FRAMES) {
        continue;
      }
    }
    out.push({frame, sfx: e.sfx, volume: Math.round(e.volume * 100) / 100});
    lastAny = frame;
    lastBySfx.set(e.sfx, frame);
  }
  return out;
};

// ---------------------------------------------------------------------------
// Bake one clip
// ---------------------------------------------------------------------------

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = join(ROOT, 'public', 'baked');

const arenaHue = (params: Record<string, number>): number => Math.round(params.hue ?? 0);

const bakeClip = (clip: ClipSpec, tune: boolean) => {
  const entry = RULES[clip.rule];
  const started = performance.now();
  const params = {...clip.params};
  const tuned: Record<string, number> = {};
  let predicted = NaN;
  if (tune) {
    const res = tuneClip(clip, entry);
    if (res) {
      params[entry.tune.param] = res.value;
      tuned[entry.tune.param] = Math.round(res.value * 1e6) / 1e6;
      predicted = res.doneAt;
    }
  }

  const sim = entry.create(clip.seed, params);
  const frames: FrameSnapshot[] = [];
  const raw: SimEvent[] = [];
  let doneFrame: number | null = null;
  let peakBodies = 0;

  for (let f = 0; f < CLIP_FRAMES; f++) {
    if (f > 0) {
      for (let s = 0; s < SUBSTEPS_PER_FRAME; s++) {
        sim.step();
        raw.push(...sim.drainEvents());
      }
    }
    const snap = sim.snapshot();
    const bodies = snap.balls.length / 4;
    if (bodies > MAX_BODIES_PER_FRAME) snap.balls.length = MAX_BODIES_PER_FRAME * 4;
    peakBodies = Math.max(peakBodies, bodies + snap.persistentCount);
    if (snap.done && doneFrame === null) doneFrame = f;
    frames.push(snap);
  }

  const framesFile: FramesFile = {
    clipId: clip.id,
    fps: VIDEO_FPS,
    simHz: SIM_HZ,
    durationInFrames: CLIP_FRAMES,
    doneFrame,
    arenaHue: arenaHue(params),
    tuned,
    trailFrames: sim.trailFrames ?? 8,
    ballStyle: sim.ballStyle ?? 'solid',
    persistent: sim.persistent?.() ?? [],
    staticPaths: sim.staticPaths?.() ?? [],
    // Optional render hints: only written when a simulation sets them, so older clips' JSON is unchanged.
    ...(sim.persistentMode !== undefined && {persistentMode: sim.persistentMode}),
    ...(sim.revealCanvas !== undefined && {revealCanvas: sim.revealCanvas}),
    ...(sim.bloom !== undefined && {bloom: sim.bloom}),
    frames,
  };
  const events = toAudioEvents(raw);
  const eventsFile: EventsFile = {clipId: clip.id, fps: VIDEO_FPS, events};

  const dir = join(OUT_DIR, clip.id);
  mkdirSync(dir, {recursive: true});
  const framesJson = JSON.stringify(framesFile);
  writeFileSync(join(dir, 'frames.json'), framesJson);
  writeFileSync(join(dir, 'events.json'), JSON.stringify(eventsFile));

  const ms = Math.round(performance.now() - started);
  const doneAt = doneFrame === null ? 'never' : `${(doneFrame / VIDEO_FPS).toFixed(1)}s`;
  const tunedStr = Object.entries(tuned)
    .map(([k, v]) => `${k}=${v}${Number.isFinite(predicted) ? '' : ' (no candidate finished)'}`)
    .join(' ');
  console.log(
    `${clip.id.padEnd(22)} done@${doneAt.padEnd(6)} bodies≤${String(peakBodies).padEnd(5)} ` +
      `events=${String(events.length).padEnd(4)} ${(framesJson.length / 1e6).toFixed(1)}MB ${ms}ms ${tunedStr}`,
  );
};

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const argValue = (flag: string): string | undefined => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const main = () => {
  const only = argValue('--only')?.split(',');
  const rule = argValue('--rule');
  const tune = !process.argv.includes('--no-tune');
  const clips = CLIPS.filter((c) => (!only || only.includes(c.id)) && (!rule || c.rule === rule));
  if (clips.length === 0) {
    console.error('No clips matched.');
    process.exit(1);
  }
  console.log(`Baking ${clips.length} clip(s) at ${SIM_HZ} Hz → ${VIDEO_FPS} fps, ${CLIP_FRAMES} frames each`);
  for (const clip of clips) bakeClip(clip, tune);
};

main();

/**
 * Shared data contracts between the offline physics bake (Node) and the
 * Remotion renderer (browser). Nothing in here may import React or Remotion.
 */

// ---------------------------------------------------------------------------
// Video / timing constants
// ---------------------------------------------------------------------------

export const VIDEO_FPS = 60;
export const SIM_HZ = 240;
/** Physics substeps per rendered frame (240 / 60 = 4). */
export const SUBSTEPS_PER_FRAME = SIM_HZ / VIDEO_FPS;
/** Landscape 16:9. */
export const VIDEO_WIDTH = 1920;
export const VIDEO_HEIGHT = 1080;
export const CLIP_SECONDS = 30;
export const CLIP_FRAMES = CLIP_SECONDS * VIDEO_FPS;

/** Where world origin (arena centre) lands on the 1920x1080 canvas. */
export const ARENA_CENTER_X = VIDEO_WIDTH / 2;
export const ARENA_CENTER_Y = 612;
/**
 * World px → screen px. Simulations run in a fixed world (arenas up to ~480 px
 * radius); the renderer scales it so the arena fits under the headline at 16:9.
 */
export const ARENA_VIEW_SCALE = 0.88;
/** Everything above this screen y belongs to the headline; the scene is clipped below it. */
export const SCENE_TOP = 150;

// ---------------------------------------------------------------------------
// Frame snapshots (frames.json)
// ---------------------------------------------------------------------------

export type ArenaShape =
  | {
      kind: 'circle';
      /** Radius in px. */
      r: number;
      /** Optional opening in the ring (splitter rule). Angles in radians. */
      gap?: {angle: number; half: number};
    }
  | {
      kind: 'polygon';
      /** Circumradius in px. */
      r: number;
      sides: number;
      rotation: number;
    }
  | {
      kind: 'ellipse';
      /** Semi-major (x) and semi-minor (y) axes in px. Foci are drawn too. */
      a: number;
      b: number;
    }
  | {
      kind: 'rect';
      /** Half-width and half-height in px (centred on the arena origin). */
      hw: number;
      hh: number;
    }
  | {kind: 'none'};

/** Stride of FrameSnapshot.bars entries: [x1, y1, x2, y2, width, kind, hue]. */
export const BAR_STRIDE = 7;
/** Bar kinds: a solid machine part, a glowing energy beam, or a thin thread (pendulum string). */
export const BAR_SOLID = 0;
export const BAR_BEAM = 1;
export const BAR_THREAD = 2;

/** Stride of FrameSnapshot.wells entries: [x, y, coreRadius, influenceRadius, hue]. */
export const WELL_STRIDE = 5;

/**
 * Stride of FrameSnapshot.rings entries: [radius, gapAngle, gapHalf, hue, thickness].
 * Concentric rings centred on the arena with one opening of ±gapHalf radians around gapAngle.
 */
export const RING_STRIDE = 5;

/** 'solid' glowing ball, 'ring' outlined disc (packing), 'cell' membrane + nucleus (mitosis). */
export type BallStyle = 'solid' | 'ring' | 'cell';

/**
 * How FramesFile.persistent is drawn: 'bodies' (default) as frozen balls, or
 * 'revealMask' as circles cut out of a dark matte to expose a gradient canvas.
 */
export type PersistentMode = 'bodies' | 'revealMask';

export interface HudEntry {
  label: string;
  value: string;
  /** Render the value in the accent (red) colour. */
  accent?: boolean;
}

export interface FrameSnapshot {
  arena: ArenaShape;
  /** Flat array: [x, y, radius, hue] per ball, world px, rounded to 0.1. */
  balls: number[];
  /** Flat array: [x1, y1, x2, y2] per extra solid segment (e.g. crusher arm). */
  segments: number[];
  /** 0..1 – arena stroke pulse, set to 1 on a "rule trigger" and decays. */
  flash: number;
  hud: HudEntry[];
  /** True once the rule's natural end condition has been reached. */
  done: boolean;
  /**
   * Number of entries of FramesFile.persistent visible on this frame.
   * Bodies that never move again (e.g. frozen packed circles) live there once
   * instead of being repeated in every frame's `balls` array.
   */
  persistentCount: number;
  /**
   * Optional thick strokes drawn over the bodies, flat [x1, y1, x2, y2, width, kind, hue]
   * (see BAR_STRIDE / BAR_SOLID / BAR_BEAM): saber beams, press plates, piston rods.
   */
  bars?: number[];
  /** Optional gravity wells, flat [x, y, coreRadius, influenceRadius, hue] (see WELL_STRIDE). */
  wells?: number[];
  /** Optional rotating rings with a gap, flat [radius, gapAngle, gapHalf, hue, thickness] (see RING_STRIDE). */
  rings?: number[];
}

export interface FramesFile {
  clipId: string;
  fps: number;
  simHz: number;
  durationInFrames: number;
  /** Frame index on which `done` first became true, or null. */
  doneFrame: number | null;
  /** Base hue of the arena stroke (0-360). */
  arenaHue: number;
  /** Parameter values chosen by the bake-time tuner, for reference. */
  tuned: Record<string, number>;
  /** Ghost-trail length in frames (0 disables trails). */
  trailFrames: number;
  /** 'solid' glowing balls, or 'ring' outlined discs (packing). */
  ballStyle: BallStyle;
  /** Flat [x, y, radius, hue] of bodies that stay put once they appear. */
  persistent: number[];
  /** Static polylines (flat [x0, y0, x1, y1, ...]) drawn under the balls, e.g. a track. */
  staticPaths: number[][];
  /** Optional, default 'bodies'. Only written when a simulation sets it. */
  persistentMode?: PersistentMode;
  /** revealMask only: half-size of the hidden canvas rectangle (centred on the arena). */
  revealCanvas?: {hw: number; hh: number};
  /** Optional bloom strength multiplier, default 1. Only written when a simulation sets it. */
  bloom?: number;
  frames: FrameSnapshot[];
}

// ---------------------------------------------------------------------------
// Audio events (events.json)
// ---------------------------------------------------------------------------

/** Pentatonic notes note_00..note_14 plus one-shot effects. */
export const NOTE_COUNT = 15;
export type NoteSfx = `note_${string}`;
export type EffectSfx =
  | 'split'
  | 'escape'
  | 'crush'
  | 'morph'
  | 'finish'
  | 'converge'
  | 'freeze'
  | 'slice'
  | 'press'
  | 'whoosh'
  | 'clink';
export type SfxName = NoteSfx | EffectSfx;

export const EFFECT_SFX: EffectSfx[] = [
  'split',
  'escape',
  'crush',
  'morph',
  'finish',
  'converge',
  'freeze',
  'slice',
  'press',
  'whoosh',
  'clink',
];

export const noteSfx = (index: number): NoteSfx => {
  const i = ((Math.floor(index) % NOTE_COUNT) + NOTE_COUNT) % NOTE_COUNT;
  return `note_${String(i).padStart(2, '0')}`;
};

/** Raw event emitted by a simulation during a physics substep. */
export interface SimEvent {
  /** Simulation time in seconds. */
  t: number;
  sfx: SfxName;
  /** 0..1 */
  volume: number;
  /** Higher wins when several events land on the same frame. */
  priority: number;
}

/** Frame-quantised, throttled event used by the renderer. */
export interface AudioEvent {
  frame: number;
  sfx: SfxName;
  volume: number;
}

export interface EventsFile {
  clipId: string;
  fps: number;
  events: AudioEvent[];
}

// ---------------------------------------------------------------------------
// Simulation contract
// ---------------------------------------------------------------------------

export interface Simulation {
  /** Advance by one fixed physics step (1 / SIM_HZ seconds). */
  step(): void;
  snapshot(): FrameSnapshot;
  /** Returns and clears the events emitted since the last call. */
  drainEvents(): SimEvent[];
  /** Natural end condition reached. */
  readonly done: boolean;
  /** Simulation time in seconds. */
  readonly time: number;
  /** Optional: bodies that never move once added (see FramesFile.persistent). */
  persistent?(): number[];
  /** Optional: static geometry drawn every frame (see FramesFile.staticPaths). */
  staticPaths?(): number[][];
  /** Optional: preferred ghost-trail length in frames. */
  readonly trailFrames?: number;
  readonly ballStyle?: BallStyle;
  readonly persistentMode?: PersistentMode;
  readonly revealCanvas?: {hw: number; hh: number};
  readonly bloom?: number;
}

export type RuleId =
  | 'shrinkingCircle'
  | 'splitterCrusher'
  | 'polygonMorph'
  | 'ellipseFocus'
  | 'circlePacking'
  | 'spiralTrack'
  | 'lightsaberSlice'
  | 'hydraulicPress'
  | 'gravityOrbital'
  | 'cellMitosis'
  | 'gravityWells'
  | 'paintReveal'
  | 'pendulumWave'
  | 'galtonBoard'
  | 'mergeBalls'
  | 'ringEscape';

/** One-line headline: `lead` in white, then `punch` in the clip's accent colour. */
export interface RuleText {
  lead: string;
  punch: string;
}

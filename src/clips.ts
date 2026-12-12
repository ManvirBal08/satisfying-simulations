/**
 * Clip manifest shared by the bake script (Node) and Root.tsx (browser).
 * Pure data – safe to import from both sides.
 */
import type {PaletteId} from './components/palettes';
import type {RuleId, RuleText} from './engine/types';
import {CELL_MITOSIS_RULE} from './simulations/cellMitosis';
import {CIRCLE_PACKING_RULE} from './simulations/circlePacking';
import {ELLIPSE_FOCUS_RULE} from './simulations/ellipseFocus';
import {GALTON_BOARD_RULE} from './simulations/galtonBoard';
import {GRAVITY_ORBITAL_RULE} from './simulations/gravityOrbital';
import {GRAVITY_WELLS_RULE} from './simulations/gravityWells';
import {HYDRAULIC_PRESS_RULE} from './simulations/hydraulicPress';
import {LIGHTSABER_SLICE_RULE} from './simulations/lightsaberSlice';
import {MERGE_BALLS_RULE} from './simulations/mergeBalls';
import {PAINT_REVEAL_RULE} from './simulations/paintReveal';
import {PENDULUM_WAVE_RULE} from './simulations/pendulumWave';
import {POLYGON_MORPH_RULE} from './simulations/polygonMorph';
import {RING_ESCAPE_RULE} from './simulations/ringEscape';
import {SHRINKING_CIRCLE_RULE} from './simulations/shrinkingCircle';
import {SPIRAL_TRACK_RULE} from './simulations/spiralTrack';
import {SPLITTER_CRUSHER_RULE} from './simulations/splitterCrusher';

export const RULE_TEXT: Record<RuleId, RuleText> = {
  shrinkingCircle: SHRINKING_CIRCLE_RULE,
  splitterCrusher: SPLITTER_CRUSHER_RULE,
  polygonMorph: POLYGON_MORPH_RULE,
  ellipseFocus: ELLIPSE_FOCUS_RULE,
  circlePacking: CIRCLE_PACKING_RULE,
  spiralTrack: SPIRAL_TRACK_RULE,
  lightsaberSlice: LIGHTSABER_SLICE_RULE,
  hydraulicPress: HYDRAULIC_PRESS_RULE,
  gravityOrbital: GRAVITY_ORBITAL_RULE,
  cellMitosis: CELL_MITOSIS_RULE,
  gravityWells: GRAVITY_WELLS_RULE,
  paintReveal: PAINT_REVEAL_RULE,
  pendulumWave: PENDULUM_WAVE_RULE,
  galtonBoard: GALTON_BOARD_RULE,
  mergeBalls: MERGE_BALLS_RULE,
  ringEscape: RING_ESCAPE_RULE,
};

export interface ClipSpec {
  /** Composition id and folder name under public/baked/. Letters, digits, hyphens. */
  id: string;
  rule: RuleId;
  /** Colour palette for bodies, arena, trails and headline accent (render-time only). */
  palette: PaletteId;
  seed: number;
  /** Overrides for the rule's defaults. Setting the tuned key disables auto-tuning. */
  params: Record<string, number>;
  /** Override the bake-time tuner's target end time (seconds). */
  targetDoneSeconds?: number;
}

/**
 * Every baked clip. Each one is registered as its own composition in Root.tsx;
 * COMPILATION_ORDER below picks which ones make the 8-minute compilation.
 */
export const CLIPS: ClipSpec[] = [
  {id: 'shrinking-circle-a', rule: 'shrinkingCircle', palette: 'ember', seed: 101, params: {ballCount: 1, hue: 190}},
  {id: 'splitter-crusher-a', rule: 'splitterCrusher', palette: 'magenta', seed: 202, params: {hue: 330}},
  {id: 'polygon-morph-a', rule: 'polygonMorph', palette: 'gold', seed: 303, params: {startSides: 3, targetSides: 48, hue: 45}},
  {id: 'ellipse-focus-a', rule: 'ellipseFocus', palette: 'aurora', seed: 404, params: {hue: 160}},
  {id: 'circle-packing-a', rule: 'circlePacking', palette: 'emerald', seed: 505, params: {hue: 200}},
  {id: 'spiral-track-a', rule: 'spiralTrack', palette: 'violet', seed: 606, params: {hue: 280}},
  {id: 'shrinking-circle-b', rule: 'shrinkingCircle', palette: 'glacier', seed: 707, params: {ballCount: 2, gravity: 1250, hue: 120}},
  {id: 'splitter-crusher-b', rule: 'splitterCrusher', palette: 'ember', seed: 808, params: {startBalls: 2, ringOmega: -0.9, hue: 20}},
  {id: 'polygon-morph-b', rule: 'polygonMorph', palette: 'magenta', seed: 909, params: {startSides: 4, targetSides: 48, ballCount: 2, hue: 300}},
  {id: 'ellipse-focus-b', rule: 'ellipseFocus', palette: 'gold', seed: 1010, params: {a: 480, b: 290, startRays: 8, hue: 30}},
  {id: 'circle-packing-b', rule: 'circlePacking', palette: 'crimson', seed: 1111, params: {hue: 330, growthRate: 70}},
  {id: 'spiral-track-b', rule: 'spiralTrack', palette: 'emerald', seed: 1212, params: {turns: 8, ballRadius: 11, hue: 140}},
  {id: 'shrinking-circle-c', rule: 'shrinkingCircle', palette: 'magenta', seed: 1313, params: {ballCount: 3, ballRadius: 22, hue: 50}},
  {id: 'splitter-crusher-c', rule: 'splitterCrusher', palette: 'violet', seed: 1414, params: {armOmega: 2.2, gravity: 1300, hue: 200}},
  {id: 'polygon-morph-c', rule: 'polygonMorph', palette: 'aurora', seed: 1515, params: {startSides: 4, targetSides: 48, ballCount: 1, ballRadius: 34, hue: 160}},
  {id: 'circle-packing-c', rule: 'circlePacking', palette: 'sunset', seed: 1616, params: {hue: 50, arenaRadius: 480, minClearance: 2}},
  {id: 'lightsaber-slice-a', rule: 'lightsaberSlice', palette: 'neon', seed: 1717, params: {hue: 150, beamHue: 275}},
  // One big orange ball (foundry hue 0); every crush shifts pieces 40° toward gold.
  // The finish is ~5.6 press periods in, so the period is set directly (no tuning run).
  {id: 'hydraulic-press-a', rule: 'hydraulicPress', palette: 'foundry', seed: 1818, params: {hue: 0, pressPeriod: 2.7}},
  {id: 'gravity-orbital-a', rule: 'gravityOrbital', palette: 'sunset', seed: 1919, params: {hue: 170}},
  {id: 'cell-mitosis-a', rule: 'cellMitosis', palette: 'coral', seed: 2020, params: {hue: 20}},
  {id: 'gravity-wells-a', rule: 'gravityWells', palette: 'royal', seed: 2121, params: {hue: 190}},
  {id: 'paint-reveal-a', rule: 'paintReveal', palette: 'prism', seed: 2222, params: {}},
  // The cycle length is the finish time itself, so it is set directly (no tuning).
  {id: 'pendulum-wave-a', rule: 'pendulumWave', palette: 'glacier', seed: 2323, params: {hue: 0, cycleSeconds: 24}},
  {id: 'galton-board-a', rule: 'galtonBoard', palette: 'citrus', seed: 2424, params: {hue: 0}},
  {id: 'merge-balls-a', rule: 'mergeBalls', palette: 'crimson', seed: 2525, params: {hue: 0}},
  {id: 'ring-escape-a', rule: 'ringEscape', palette: 'candy', seed: 2626, params: {hue: 0}},
];

/**
 * Compilation running order: 16 x 30 s = 8:00, the best variant of each of the
 * 16 rules. Every clip has its own palette, warm and cool palettes alternate,
 * and look-alike rules (packing / mitosis, the two gravity rules) are kept apart.
 */
export const COMPILATION_ORDER: string[] = [
  'shrinking-circle-c', // magenta – three balls squeezed into a tiny ring
  'hydraulic-press-a', // foundry
  'pendulum-wave-a', // glacier
  'lightsaber-slice-a', // neon
  'ring-escape-a', // candy
  'ellipse-focus-b', // gold – wide ellipse, 8 starting rays
  'circle-packing-a', // emerald
  'merge-balls-a', // crimson
  'polygon-morph-c', // aurora – one big ball
  'galton-board-a', // citrus
  'gravity-wells-a', // royal
  'cell-mitosis-a', // coral
  'spiral-track-a', // violet
  'gravity-orbital-a', // sunset
  'paint-reveal-a', // prism
  'splitter-crusher-b', // ember – two starting balls
];

export const COMPILATION_CLIPS: ClipSpec[] = COMPILATION_ORDER.map((id) => {
  const clip = CLIPS.find((c) => c.id === id);
  if (!clip) throw new Error(`COMPILATION_ORDER references unknown clip "${id}"`);
  return clip;
});

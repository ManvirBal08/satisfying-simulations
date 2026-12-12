/**
 * Clip manifest shared by the bake script (Node) and Root.tsx (browser).
 * Pure data – safe to import from both sides.
 */
import type {PaletteId} from './components/palettes';
import type {RuleId, RuleText} from './engine/types';
import {CIRCLE_PACKING_RULE} from './simulations/circlePacking';
import {ELLIPSE_FOCUS_RULE} from './simulations/ellipseFocus';
import {GRAVITY_ORBITAL_RULE} from './simulations/gravityOrbital';
import {HYDRAULIC_PRESS_RULE} from './simulations/hydraulicPress';
import {LIGHTSABER_SLICE_RULE} from './simulations/lightsaberSlice';
import {POLYGON_MORPH_RULE} from './simulations/polygonMorph';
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
  {id: 'shrinking-circle-c', rule: 'shrinkingCircle', palette: 'citrus', seed: 1313, params: {ballCount: 3, ballRadius: 22, hue: 50}},
  {id: 'splitter-crusher-c', rule: 'splitterCrusher', palette: 'violet', seed: 1414, params: {armOmega: 2.2, gravity: 1300, hue: 200}},
  {id: 'polygon-morph-c', rule: 'polygonMorph', palette: 'aurora', seed: 1515, params: {startSides: 4, targetSides: 48, ballCount: 1, ballRadius: 34, hue: 160}},
  {id: 'circle-packing-c', rule: 'circlePacking', palette: 'sunset', seed: 1616, params: {hue: 50, arenaRadius: 480, minClearance: 2}},
  {id: 'lightsaber-slice-a', rule: 'lightsaberSlice', palette: 'crimson', seed: 1717, params: {hue: 150, beamHue: 275}},
  {id: 'hydraulic-press-a', rule: 'hydraulicPress', palette: 'citrus', seed: 1818, params: {hue: 200}},
  {id: 'gravity-orbital-a', rule: 'gravityOrbital', palette: 'sunset', seed: 1919, params: {hue: 170}},
];

/**
 * Compilation running order: 16 x 30 s = 8:00. Rules are interleaved so no
 * two neighbouring clips use the same rule.
 */
export const COMPILATION_ORDER: string[] = [
  'shrinking-circle-a',
  'splitter-crusher-a',
  'polygon-morph-a',
  'ellipse-focus-a',
  'circle-packing-a',
  'spiral-track-a',
  'lightsaber-slice-a',
  'hydraulic-press-a',
  'gravity-orbital-a',
  'shrinking-circle-b',
  'splitter-crusher-b',
  'polygon-morph-b',
  'ellipse-focus-b',
  'circle-packing-b',
  'spiral-track-b',
  'polygon-morph-c',
];

export const COMPILATION_CLIPS: ClipSpec[] = COMPILATION_ORDER.map((id) => {
  const clip = CLIPS.find((c) => c.id === id);
  if (!clip) throw new Error(`COMPILATION_ORDER references unknown clip "${id}"`);
  return clip;
});

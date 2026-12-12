/**
 * Channel identity: colour tokens, fonts and the body palette.
 *
 * Baked frames store an abstract hue (0-360) per body. Rather than using it
 * as a raw HSL hue, the renderer maps it onto a curated cool gradient
 * (mint → cyan → ice → violet → mint), so every clip stays on-brand without
 * re-baking or touching simulation code. Warm amber is reserved for state
 * changes (rule triggers, finish).
 */
import {loadFont} from '@remotion/fonts';
import {staticFile} from 'remotion';

export const COLORS = {
  background: '#07090E',
  /** Soft lift behind the arena. */
  backgroundLift: '#0E1522',
  text: '#EAF2FF',
  textMuted: 'rgba(196, 214, 240, 0.52)',
  textFaint: 'rgba(196, 214, 240, 0.32)',
  mint: '#5EF2C2',
  cyan: '#3FD8F5',
  ice: '#9FD4FF',
  violet: '#A98BFF',
  amber: '#FFB547',
  hairline: 'rgba(159, 212, 255, 0.14)',
  panel: 'rgba(159, 212, 255, 0.035)',
} as const;

export type Rgb = readonly [number, number, number];

export const AMBER_RGB: Rgb = [255, 181, 71];
/** Deeper amber for glowing canvas strokes: the additive bloom brightens it back to ~#FFB547. */
export const AMBER_GLOW_RGB: Rgb = [255, 138, 28];
export const ICE_RGB: Rgb = [159, 212, 255];
export const SOLID_ICE_RGB: Rgb = [227, 238, 255];

/** Cyclic gradient stops for body colours. */
const STOPS: Rgb[] = [
  [94, 242, 194], // mint
  [63, 216, 245], // cyan
  [159, 212, 255], // ice
  [169, 139, 255], // violet
];

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** One precomputed colour per integer hue: cheap lookups for thousands of bodies per frame. */
const PALETTE: Rgb[] = Array.from({length: 360}, (_, h) => {
  const pos = (h / 360) * STOPS.length;
  const i = Math.floor(pos);
  return mix(STOPS[i % STOPS.length], STOPS[(i + 1) % STOPS.length], pos - i);
});

export const paletteRgb = (hue: number): Rgb => PALETTE[((Math.round(hue) % 360) + 360) % 360];

export const rgba = (c: Rgb, alpha = 1): string =>
  `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${alpha})`;

// ---------------------------------------------------------------------------
// Fonts – self-hosted in public/fonts (SIL OFL 1.1), so renders never depend
// on network access. loadFont() holds the render until each face is ready.
// ---------------------------------------------------------------------------

const FONT_FACES: {family: string; file: string; weight: string}[] = [
  {family: 'Space Grotesk', file: 'space-grotesk-latin-500-normal.woff2', weight: '500'},
  {family: 'Space Grotesk', file: 'space-grotesk-latin-700-normal.woff2', weight: '700'},
  {family: 'JetBrains Mono', file: 'jetbrains-mono-latin-400-normal.woff2', weight: '400'},
  {family: 'JetBrains Mono', file: 'jetbrains-mono-latin-600-normal.woff2', weight: '600'},
];

for (const face of FONT_FACES) {
  loadFont({family: face.family, url: staticFile(`fonts/${face.file}`), weight: face.weight, format: 'woff2'}).catch(
    (err: unknown) => console.error(`Failed to load font ${face.family} ${face.weight}`, err),
  );
}

export const FONTS = {
  display: '"Space Grotesk", "Helvetica Neue", Arial, sans-serif',
  mono: '"JetBrains Mono", "SF Mono", Menlo, Consolas, monospace',
} as const;

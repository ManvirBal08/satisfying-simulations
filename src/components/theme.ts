/**
 * Channel identity shared by every clip: background, text and fonts.
 * Per-clip colours live in palettes.ts.
 */
import {loadFont} from '@remotion/fonts';
import {staticFile} from 'remotion';
import type {Rgb} from './palettes';

export const COLORS = {
  background: '#07080C',
  text: '#F2F4F8',
} as const;

export const WHITE: Rgb = [255, 255, 255];
/** Dark steel body + light rim used for solid machine parts (press plate, saber hilt). */
export const STEEL_RGB: Rgb = [28, 32, 42];
export const STEEL_RIM_RGB: Rgb = [214, 220, 232];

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

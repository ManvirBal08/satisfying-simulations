/**
 * Per-clip colour palettes. Pure data + maths (no React / Remotion imports) so
 * clips.ts can reference palette ids from both the Node bake and the browser.
 *
 * Baked frames store an abstract hue (0-360) per body; the renderer maps it
 * onto the clip's palette by walking its `bodies` stops cyclically. Changing a
 * clip's palette therefore never requires a re-bake.
 */

export type Rgb = readonly [number, number, number];

export interface Palette {
  /** Body colours, walked cyclically by baked hue. 3-5 stops. */
  bodies: Rgb[];
  /** Arena outline / track colour. */
  arena: Rgb;
  /** Trails are tinted toward this colour. */
  trail: Rgb;
  /** Headline emphasis, energy beams and the finished-arena tint. */
  accent: Rgb;
}

const hex = (h: string): Rgb => {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export const PALETTES = {
  ember: {
    bodies: [hex('#FF3B30'), hex('#FF6A2B'), hex('#FF9F1C'), hex('#FFC145')],
    arena: hex('#FF7A45'),
    trail: hex('#FF3B30'),
    accent: hex('#FFC145'),
  },
  gold: {
    bodies: [hex('#FFB703'), hex('#FFD166'), hex('#F4A261'), hex('#FFE8A3')],
    arena: hex('#FFCB47'),
    trail: hex('#F4A261'),
    accent: hex('#FFE08A'),
  },
  crimson: {
    bodies: [hex('#E5383B'), hex('#FF5A5F'), hex('#FF8FA3'), hex('#C9184A')],
    arena: hex('#FF6B72'),
    trail: hex('#A4161A'),
    accent: hex('#FF2A3D'),
  },
  emerald: {
    bodies: [hex('#00C896'), hex('#2DE1A6'), hex('#7CF29A'), hex('#C6F68D')],
    arena: hex('#34E3A4'),
    trail: hex('#00A878'),
    accent: hex('#C6F68D'),
  },
  magenta: {
    bodies: [hex('#FF2E93'), hex('#FF5CB8'), hex('#E040FB'), hex('#FF8AD8')],
    arena: hex('#FF4FA3'),
    trail: hex('#B5179E'),
    accent: hex('#FFB3E1'),
  },
  violet: {
    bodies: [hex('#7C3AED'), hex('#A78BFA'), hex('#C084FC'), hex('#E9D5FF')],
    arena: hex('#B794F6'),
    trail: hex('#6D28D9'),
    accent: hex('#C77DFF'),
  },
  sunset: {
    bodies: [hex('#FF4D6D'), hex('#FF8E3C'), hex('#FFC857'), hex('#C77DFF')],
    arena: hex('#FF8E3C'),
    trail: hex('#FF4D6D'),
    accent: hex('#FFC857'),
  },
  aurora: {
    bodies: [hex('#00F5A0'), hex('#00D9F5'), hex('#B388FF'), hex('#FF61D2')],
    arena: hex('#7DF9D2'),
    trail: hex('#00B4D8'),
    accent: hex('#FF61D2'),
  },
  citrus: {
    bodies: [hex('#F9F871'), hex('#FFC75F'), hex('#FF9671'), hex('#9BDE7E')],
    arena: hex('#FFC75F'),
    trail: hex('#FF9671'),
    accent: hex('#F9F871'),
  },
  glacier: {
    bodies: [hex('#5EF2C2'), hex('#3FD8F5'), hex('#9FD4FF'), hex('#A98BFF')],
    arena: hex('#9FD4FF'),
    trail: hex('#3FD8F5'),
    accent: hex('#5EF2C2'),
  },
  /** Neon red beam over amber / white orbs (lightsaber). */
  neon: {
    bodies: [hex('#FFB000'), hex('#FFC93C'), hex('#FFE3A1'), hex('#FFF8EC')],
    arena: hex('#FF3B5C'),
    trail: hex('#FF8C00'),
    accent: hex('#FF1E3C'),
  },
  /** Industrial orange with gold sparks (hydraulic press). Hue 0-90 = orange, 180-270 = gold. */
  foundry: {
    bodies: [hex('#FF6A00'), hex('#FF8C1A'), hex('#FFC233'), hex('#FFE066')],
    arena: hex('#FF7A1A'),
    trail: hex('#D9480F'),
    accent: hex('#FFC233'),
  },
  /** Coral / peach (cell mitosis). */
  coral: {
    bodies: [hex('#FF6F61'), hex('#FF8A80'), hex('#FFA987'), hex('#FFCBA4')],
    arena: hex('#FF9E80'),
    trail: hex('#FF6F61'),
    accent: hex('#FFB997'),
  },
  /** Violet and gold (gravity wells). Hue 0-90 = violet, 180-270 = gold. */
  royal: {
    bodies: [hex('#8B5CF6'), hex('#B794F6'), hex('#FFC53D'), hex('#FFDF85')],
    arena: hex('#A78BFA'),
    trail: hex('#7C3AED'),
    accent: hex('#FFC53D'),
  },
  /** Pink, apricot, mint and lilac (ring escape). */
  candy: {
    bodies: [hex('#FF6FAE'), hex('#FFB26B'), hex('#6FF2C4'), hex('#B69CFF')],
    arena: hex('#FF9CC9'),
    trail: hex('#FF6FAE'),
    accent: hex('#6FF2C4'),
  },
  /** Full spectrum (paint reveal): stops are also the hidden canvas gradient, left to right. */
  prism: {
    bodies: [
      hex('#FF3B30'),
      hex('#FF9500'),
      hex('#FFCC00'),
      hex('#34C759'),
      hex('#00C7BE'),
      hex('#007AFF'),
      hex('#AF52DE'),
    ],
    arena: hex('#E8ECF4'),
    trail: hex('#FFFFFF'),
    accent: hex('#FF9500'),
  },
} satisfies Record<string, Palette>;

export type PaletteId = keyof typeof PALETTES;

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export const rgba = (c: Rgb, alpha = 1): string =>
  `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${alpha})`;

export const cssRgb = (c: Rgb): string => rgba(c, 1);

/** One precomputed colour per integer hue, per palette: cheap lookups for thousands of bodies. */
const LUTS = new Map<PaletteId, Rgb[]>();

export const bodyLut = (id: PaletteId): Rgb[] => {
  const cached = LUTS.get(id);
  if (cached) return cached;
  const stops = PALETTES[id].bodies;
  const lut = Array.from({length: 360}, (_, h) => {
    const pos = (h / 360) * stops.length;
    const i = Math.floor(pos);
    return mix(stops[i % stops.length], stops[(i + 1) % stops.length], pos - i);
  });
  LUTS.set(id, lut);
  return lut;
};

export const lutColor = (lut: Rgb[], hue: number): Rgb => lut[((Math.round(hue) % 360) + 360) % 360];

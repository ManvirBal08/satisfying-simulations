/**
 * Synthesises every SFX referenced by events.json into public/sfx/*.wav
 * (mono, 44.1 kHz, 16-bit PCM). Fully deterministic – no external assets.
 *
 *   npm run sfx
 */
import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mulberry32} from '../src/engine/math';
import {type EffectSfx, NOTE_COUNT, noteSfx} from '../src/engine/types';

const SR = 44100;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'sfx');

const buffer = (seconds: number) => new Float32Array(Math.ceil(seconds * SR));

/** Bell / marimba-ish tone: a few inharmonic partials with exponential decay. */
const bell = (out: Float32Array, freq: number, start: number, gain: number, decay: number) => {
  const partials: [number, number, number][] = [
    [1, 1, 1],
    [2.0, 0.35, 1.6],
    [3.01, 0.18, 2.4],
    [4.2, 0.08, 3.5],
  ];
  const s0 = Math.floor(start * SR);
  for (let i = s0; i < out.length; i++) {
    const t = (i - s0) / SR;
    const attack = Math.min(1, t / 0.004);
    let v = 0;
    for (const [mul, amp, dk] of partials) {
      v += amp * Math.sin(2 * Math.PI * freq * mul * t) * Math.exp(-t * decay * dk);
    }
    out[i] += v * attack * gain;
  }
};

const sweep = (out: Float32Array, f0: number, f1: number, gain: number, decay: number) => {
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const k = t / (out.length / SR);
    const f = f0 * Math.pow(f1 / f0, k);
    phase += (2 * Math.PI * f) / SR;
    out[i] += Math.sin(phase) * Math.exp(-t * decay) * Math.min(1, t / 0.003) * gain;
  }
};

const noise = (out: Float32Array, gain: number, decay: number, seed: number, lowpass = 0.2) => {
  const rnd = mulberry32(seed);
  let y = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    y += lowpass * (rnd() * 2 - 1 - y);
    out[i] += y * Math.exp(-t * decay) * gain;
  }
};

const normalise = (out: Float32Array, peak = 0.89) => {
  let max = 0;
  for (const v of out) max = Math.max(max, Math.abs(v));
  if (max === 0) return;
  for (let i = 0; i < out.length; i++) out[i] *= peak / max;
  // 5 ms fade-out so nothing clicks when a Sequence trims the tail.
  const fade = Math.floor(0.005 * SR);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
};

const writeWav = (name: string, data: Float32Array) => {
  normalise(data);
  const bytes = 44 + data.length * 2;
  const buf = Buffer.alloc(bytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(bytes - 8, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(data.length * 2, 40);
  for (let i = 0; i < data.length; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, data[i])) * 32767), 44 + i * 2);
  }
  writeFileSync(join(OUT, `${name}.wav`), buf);
};

mkdirSync(OUT, {recursive: true});

// Major pentatonic from C4 upward: 15 notes = 3 octaves.
const PENTATONIC = [0, 2, 4, 7, 9];
for (let i = 0; i < NOTE_COUNT; i++) {
  const semis = PENTATONIC[i % 5] + 12 * Math.floor(i / 5);
  const freq = 261.63 * Math.pow(2, semis / 12);
  const out = buffer(0.7);
  bell(out, freq, 0, 1, 6);
  writeWav(noteSfx(i), out);
}

const effects: Record<EffectSfx, () => Float32Array> = {
  split: () => {
    const out = buffer(0.25);
    sweep(out, 600, 1800, 1, 14);
    noise(out, 0.25, 30, 1, 0.6);
    return out;
  },
  escape: () => {
    const out = buffer(0.4);
    sweep(out, 1400, 300, 1, 7);
    return out;
  },
  crush: () => {
    const out = buffer(0.32);
    sweep(out, 160, 50, 1, 12);
    noise(out, 0.8, 18, 2, 0.15);
    return out;
  },
  morph: () => {
    const out = buffer(0.5);
    bell(out, 880, 0, 0.6, 7);
    bell(out, 1318.5, 0.03, 0.4, 7);
    return out;
  },
  converge: () => {
    const out = buffer(0.8);
    bell(out, 523.25, 0, 0.6, 4);
    bell(out, 659.25, 0, 0.5, 4);
    bell(out, 783.99, 0, 0.5, 4);
    return out;
  },
  freeze: () => {
    const out = buffer(0.9);
    bell(out, 130.81, 0, 1, 3.5);
    bell(out, 196.0, 0, 0.4, 4);
    return out;
  },
  finish: () => {
    const out = buffer(2.2);
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(out, f, i * 0.09, 0.7, 2.2));
    bell(out, 261.63, 0, 0.6, 1.4);
    noise(out, 0.15, 3, 3, 0.05);
    return out;
  },
  slice: () => {
    // Bright electric zap: fast down-sweep over a buzzy top end.
    const out = buffer(0.35);
    sweep(out, 2400, 700, 0.8, 11);
    sweep(out, 3600, 1800, 0.35, 16);
    noise(out, 0.35, 22, 4, 0.7);
    return out;
  },
  press: () => {
    // Heavy hydraulic thud plus a short hiss.
    const out = buffer(0.7);
    sweep(out, 110, 38, 1, 7);
    noise(out, 0.9, 10, 5, 0.08);
    noise(out, 0.2, 6, 6, 0.9);
    return out;
  },
  whoosh: () => {
    const out = buffer(0.4);
    noise(out, 0.8, 7, 7, 0.12);
    sweep(out, 500, 1100, 0.25, 9);
    return out;
  },
  clink: () => {
    const out = buffer(0.3);
    bell(out, 1760, 0, 0.7, 14);
    bell(out, 2637, 0, 0.35, 16);
    return out;
  },
};

for (const [name, make] of Object.entries(effects)) writeWav(name, make());
console.log(`Wrote ${NOTE_COUNT + Object.keys(effects).length} SFX files to ${OUT}`);

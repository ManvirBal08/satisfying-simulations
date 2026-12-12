/**
 * Rule 13 – Pendulum Wave: "Each swings a beat faster, then all realign."
 *
 * A fan of pendulums hangs from one pivot, shortest to longest. In one cycle
 * of `cycleSeconds` the longest completes `baseSwings` full swings and each
 * shorter one completes exactly one more than its neighbour. Released together,
 * they drift out of step into travelling waves and snakes, split into two
 * interleaved rows at half the cycle, and line up perfectly again at the end
 * of the cycle: the rule's finish.
 *
 * Motion is the exact small-angle solution (no integration error), so the
 * realignment is perfect; it is still sampled at 240 Hz so every pass through
 * the bottom of a swing becomes a note, pitched by length.
 */
import {clamp, r1} from '../engine/math';
import {
  BAR_SOLID,
  BAR_THREAD,
  type FrameSnapshot,
  noteSfx,
  NOTE_COUNT,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {EventBuffer} from './common';

export const PENDULUM_WAVE_RULE: RuleText = {
  lead: 'Each swings a beat faster,',
  punch: 'then all realign.',
};

export interface PendulumWaveParams {
  count: number;
  /** Pivot height (world y). */
  pivotY: number;
  /** Shortest string length and the step between neighbours (px). */
  minLength: number;
  lengthStep: number;
  bobRadius: number;
  /** Swing amplitude (radians). */
  amplitude: number;
  /** Full swings of the longest pendulum per cycle. */
  baseSwings: number;
  /** Seconds until every pendulum is back in line – tuned at bake time. */
  cycleSeconds: number;
  hue: number;
}

export const PENDULUM_WAVE_DEFAULTS: PendulumWaveParams = {
  count: 20,
  pivotY: -470,
  minLength: 230,
  lengthStep: 36,
  bobRadius: 15,
  amplitude: 0.72,
  baseSwings: 10,
  cycleSeconds: 24,
  hue: 0,
};

export const createPendulumWave = (_seed: number, params: Partial<PendulumWaveParams> = {}): Simulation => {
  const p: PendulumWaveParams = {...PENDULUM_WAVE_DEFAULTS, ...params};
  const dt = 1 / SIM_HZ;
  const ev = new EventBuffer();
  const n = p.count;

  // Index 0 is the shortest (fastest) pendulum.
  const pendulums = Array.from({length: n}, (_, j) => ({
    length: p.minLength + j * p.lengthStep,
    omega: (2 * Math.PI * (p.baseSwings + (n - 1 - j))) / p.cycleSeconds,
    hue: p.hue + (j * 300) / Math.max(1, n - 1),
    note: Math.round(((n - 1 - j) * (NOTE_COUNT - 1)) / Math.max(1, n - 1)),
    theta: p.amplitude,
  }));

  let t = 0;
  let flash = 0;
  let done = false;
  let halfway = false;

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 2.5);
    for (const q of pendulums) {
      const before = q.theta;
      q.theta = p.amplitude * Math.cos(q.omega * t);
      // Through the bottom of the swing: a note.
      if ((before > 0 && q.theta <= 0) || (before < 0 && q.theta >= 0)) {
        ev.push({t, sfx: noteSfx(q.note), volume: 0.42, priority: 1 + q.note / 20});
      }
    }
    if (!halfway && t >= p.cycleSeconds / 2) {
      halfway = true;
      flash = Math.max(flash, 0.6);
      ev.push({t, sfx: 'converge', volume: 0.8, priority: 5});
    }
    if (!done && t >= p.cycleSeconds) {
      done = true;
      flash = 1;
      ev.push({t, sfx: 'finish', volume: 1, priority: 10});
    }
  };

  const snapshot = (): FrameSnapshot => {
    const balls: number[] = [];
    const bars: number[] = [];
    for (const q of pendulums) {
      const x = r1(Math.sin(q.theta) * q.length);
      const y = r1(p.pivotY + Math.cos(q.theta) * q.length);
      // The string ends at the top of the bob (bars draw over bodies).
      const sl = q.length - p.bobRadius;
      bars.push(0, p.pivotY, r1(Math.sin(q.theta) * sl), r1(p.pivotY + Math.cos(q.theta) * sl), 2, BAR_THREAD, Math.round(q.hue));
      balls.push(x, y, p.bobRadius, Math.round(((q.hue % 360) + 360) % 360));
    }
    // Mount: a short steel beam the strings hang from.
    bars.push(-70, p.pivotY - 8, 70, p.pivotY - 8, 16, BAR_SOLID, 0);
    return {
      arena: {kind: 'none'},
      balls,
      segments: [],
      flash: r1(flash),
      hud: [{label: 'CYCLE', value: `${Math.round(clamp(t / p.cycleSeconds, 0, 1) * 100)}%`, accent: true}],
      done,
      persistentCount: 0,
      bars,
    };
  };

  return {
    step,
    snapshot,
    drainEvents: () => ev.drain(),
    trailFrames: 10,
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};

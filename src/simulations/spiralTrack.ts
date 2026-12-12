/**
 * Escalating Spiral Track – "Every lap: faster. Every end hit: split in two."
 *
 * Balls ride an Archimedean spiral (r = r0 + kθ) parametrised by arc length.
 * Each full revolution a ball completes multiplies its speed by `lapBoost`;
 * each time it hits either end of the track it bounces back and splits in
 * two (the child is a bit slower so the pair drifts apart). Population is
 * capped at `maxBalls`, after which end hits only bounce.
 */
import {r1, Rng} from '../engine/math';
import {
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {EventBuffer} from './common';

export const SPIRAL_TRACK_RULE: RuleText = {
  index: 6,
  name: 'SPIRAL RUN',
  line1: 'Every lap adds speed.',
  line2: 'Endpoints spawn twins.',
  doneLabel: 'CAP REACHED',
};

export interface SpiralTrackParams {
  innerRadius: number;
  outerRadius: number;
  turns: number;
  ballRadius: number;
  startSpeed: number;
  /** Speed multiplier per completed lap – tuned at bake time. */
  lapBoost: number;
  /** Child speed = parent speed * childSpeedScale. */
  childSpeedScale: number;
  maxSpeed: number;
  maxBalls: number;
  hue: number;
}

export const SPIRAL_TRACK_DEFAULTS: SpiralTrackParams = {
  innerRadius: 40,
  outerRadius: 460,
  turns: 6,
  ballRadius: 13,
  startSpeed: 520,
  lapBoost: 1.06,
  childSpeedScale: 0.82,
  maxSpeed: 5200,
  maxBalls: 128,
  hue: 280,
};

/** Track samples per turn when building the arc-length lookup table. */
const SAMPLES_PER_TURN = 360;

interface TrackBall {
  /** Arc length along the track, px. */
  s: number;
  dir: 1 | -1;
  speed: number;
  lap: number;
  hue: number;
}

export const createSpiralTrack = (
  seed: number,
  params: Partial<SpiralTrackParams> = {},
): Simulation => {
  const p: SpiralTrackParams = {...SPIRAL_TRACK_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const ev = new EventBuffer();

  // --- Track lookup tables: theta, x, y and cumulative arc length -----------
  const thetaMax = p.turns * Math.PI * 2;
  const k = (p.outerRadius - p.innerRadius) / thetaMax;
  const phase = rng.angle();
  const n = Math.ceil(p.turns * SAMPLES_PER_TURN);
  const thetas = new Float64Array(n + 1);
  const xs = new Float64Array(n + 1);
  const ys = new Float64Array(n + 1);
  const cum = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) {
    const th = (i / n) * thetaMax;
    const r = p.innerRadius + k * th;
    thetas[i] = th;
    xs[i] = Math.cos(th + phase) * r;
    ys[i] = Math.sin(th + phase) * r;
    if (i > 0) cum[i] = cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
  }
  const L = cum[n];

  /** Binary search the segment containing arc length s; returns [index, fraction]. */
  const locate = (s: number): [number, number] => {
    let lo = 0;
    let hi = n;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const segLen = cum[hi] - cum[lo] || 1;
    return [lo, (s - cum[lo]) / segLen];
  };
  const thetaAt = (s: number): number => {
    const [i, f] = locate(s);
    return thetas[i] + (thetas[i + 1] - thetas[i]) * f;
  };
  const posAt = (s: number): [number, number] => {
    const [i, f] = locate(s);
    return [xs[i] + (xs[i + 1] - xs[i]) * f, ys[i] + (ys[i + 1] - ys[i]) * f];
  };

  // Static geometry: decimate to keep frames.json small.
  const path: number[] = [];
  for (let i = 0; i <= n; i += 4) path.push(r1(xs[i]), r1(ys[i]));
  if (n % 4 !== 0) path.push(r1(xs[n]), r1(ys[n]));

  let t = 0;
  let flash = 0;
  let laps = 0;
  let splits = 0;
  let done = false;
  let balls: TrackBall[] = [{s: 0, dir: 1, speed: p.startSpeed, lap: 0, hue: p.hue}];

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 3);
    const born: TrackBall[] = [];

    for (const b of balls) {
      b.s += b.dir * b.speed * dt;

      // --- End hits: bounce + split --------------------------------------
      if (b.s <= 0 || b.s >= L) {
        b.s = b.s <= 0 ? -b.s : 2 * L - b.s;
        b.s = Math.min(Math.max(b.s, 0), L);
        b.dir = b.dir === 1 ? -1 : 1;
        if (balls.length + born.length < p.maxBalls) {
          splits++;
          flash = 1;
          born.push({
            s: b.s,
            dir: b.dir,
            speed: Math.max(p.startSpeed * 0.5, b.speed * p.childSpeedScale),
            lap: Math.floor(thetaAt(b.s) / (Math.PI * 2)),
            hue: b.hue + 37,
          });
          ev.push({t, sfx: 'split', volume: 0.8, priority: 3});
        } else {
          ev.push({t, sfx: noteSfx(0), volume: 0.4, priority: 1});
        }
      }

      // --- Lap counting (a lap = crossing a multiple of 2π in either direction)
      const lap = Math.floor(thetaAt(b.s) / (Math.PI * 2));
      if (lap !== b.lap) {
        b.lap = lap;
        laps++;
        b.speed = Math.min(p.maxSpeed, b.speed * p.lapBoost);
        ev.push({t, sfx: noteSfx(lap * 2 + (b.dir === 1 ? 0 : 1)), volume: 0.45, priority: 2});
      }
    }
    balls = balls.concat(born);

    if (!done && balls.length >= p.maxBalls) {
      done = true;
      flash = 1;
      ev.push({t, sfx: 'finish', volume: 1, priority: 10});
    }
  };

  const snapshot = (): FrameSnapshot => {
    const flat: number[] = [];
    let top = 0;
    for (const b of balls) {
      const [x, y] = posAt(b.s);
      flat.push(r1(x), r1(y), p.ballRadius, Math.round(((b.hue % 360) + 360) % 360));
      top = Math.max(top, b.speed);
    }
    return {
      arena: {kind: 'none'},
      balls: flat,
      segments: [],
      flash: r1(flash),
      hud: [
        {label: 'BODIES', value: String(balls.length), accent: true},
        {label: 'LAPS', value: String(laps)},
        {label: 'SPLITS', value: String(splits)},
        {label: 'PEAK SPEED', value: String(Math.round(top))},
      ],
      done,
      persistentCount: 0,
    };
  };

  return {
    step,
    snapshot,
    drainEvents: () => ev.drain(),
    staticPaths: () => [path],
    trailFrames: 8,
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};

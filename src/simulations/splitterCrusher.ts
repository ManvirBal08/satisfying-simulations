/**
 * Rule 2 – "Crushed or escaped? It splits into 3."
 *
 * Balls fall inside a rotating ring that has an opening, while a two-armed
 * crusher spins through the middle. A ball that slips out through the gap is
 * replaced by 3 smaller balls at the centre; a ball that gets pinched against
 * the wall (or slammed hard) by the crusher splits into 3 on the spot.
 * Growth is exponential, so the population is capped at `maxBalls`.
 */
import {
  type Body,
  capSpeed,
  clamp,
  collideInsideCircle,
  collideSegment,
  r1,
  Rng,
  wrapAngle,
} from '../engine/math';
import {
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {EventBuffer, flattenBodies} from './common';

export const SPLITTER_CRUSHER_RULE: RuleText = {
  index: 2,
  name: 'FISSION',
  line1: 'Pinched or slipped out?',
  line2: 'It becomes three.',
  doneLabel: 'CAP REACHED',
};

export interface SplitterCrusherParams {
  arenaRadius: number;
  startBalls: number;
  ballRadius: number;
  minRadius: number;
  /** Child radius = parent radius * splitScale. */
  splitScale: number;
  gravity: number;
  /** Angular speed of the ring (rad/s). */
  ringOmega: number;
  /** Half-angle of the ring opening (rad). */
  gapHalf: number;
  /** Angular speed of the crusher arms (rad/s). */
  armOmega: number;
  /** Arm reach as a fraction of the arena radius (armOuter is tuned at bake time). */
  armInner: number;
  armOuter: number;
  /** Relative impact speed (px/s) that crushes a ball even without a pinch. */
  crushSpeed: number;
  maxBalls: number;
  maxSpeed: number;
  hue: number;
}

export const SPLITTER_CRUSHER_DEFAULTS: SplitterCrusherParams = {
  arenaRadius: 440,
  startBalls: 1,
  ballRadius: 26,
  minRadius: 7,
  splitScale: 0.84,
  gravity: 1100,
  ringOmega: 0.8,
  gapHalf: 0.25,
  armOmega: -1.5,
  armInner: 0.14,
  armOuter: 0.9,
  crushSpeed: 1100,
  maxBalls: 200,
  maxSpeed: 2200,
  hue: 330,
};

interface Ball extends Body {
  hue: number;
  /** Seconds of crush immunity left (new-borns can't be crushed instantly). */
  immune: number;
  escaping: boolean;
}

const MIN_IMPACT = 60;
const IMMUNE_SECONDS = 0.35;

export const createSplitterCrusher = (
  seed: number,
  params: Partial<SplitterCrusherParams> = {},
): Simulation => {
  const p: SplitterCrusherParams = {...SPLITTER_CRUSHER_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const R = p.arenaRadius;
  const ev = new EventBuffer();

  let t = 0;
  let ringAngle = Math.PI / 2 + rng.range(-1, 1); // gap starts near the bottom
  let armAngle = rng.angle();
  let flash = 0;
  let escaped = 0;
  let crushed = 0;
  let done = false;
  let balls: Ball[] = [];

  const spawn = (x: number, y: number, dir: number, speed: number, r: number, hue: number): Ball => ({
    x,
    y,
    vx: Math.cos(dir) * speed,
    vy: Math.sin(dir) * speed,
    r,
    hue,
    immune: IMMUNE_SECONDS,
    escaping: false,
  });

  for (let i = 0; i < p.startBalls; i++) {
    balls.push(spawn(rng.range(-60, 60), rng.range(-80, 0), rng.angle(), rng.range(400, 650), p.ballRadius, p.hue + i * 40));
  }

  const armSegments = (): [number, number, number, number][] => {
    const segs: [number, number, number, number][] = [];
    for (const a of [armAngle, armAngle + Math.PI]) {
      const c = Math.cos(a);
      const s = Math.sin(a);
      segs.push([c * R * p.armInner, s * R * p.armInner, c * R * p.armOuter, s * R * p.armOuter]);
    }
    return segs;
  };

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 3);
    ringAngle += p.ringOmega * dt;
    armAngle += p.armOmega * dt;
    const arms = armSegments();
    const capA = ringAngle - p.gapHalf;
    const capB = ringAngle + p.gapHalf;
    const caps: [number, number][] = [
      [Math.cos(capA) * R, Math.sin(capA) * R],
      [Math.cos(capB) * R, Math.sin(capB) * R],
    ];

    const next: Ball[] = [];
    const born: Ball[] = [];
    let i = 0;
    /** Free slots if the current ball is removed (counts balls not processed yet). */
    const room = () => p.maxBalls - (next.length + born.length + (balls.length - i - 1));

    for (i = 0; i < balls.length; i++) {
      const b = balls[i];
      b.vy += p.gravity * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.immune -= dt;

      // --- Ring wall (with an opening) -----------------------------------
      const d = Math.hypot(b.x, b.y);
      const ang = Math.atan2(b.y, b.x);
      const ballHalf = Math.asin(clamp(b.r / R, 0, 1));
      const inGap = Math.abs(wrapAngle(ang - ringAngle)) < p.gapHalf - ballHalf * 0.5;
      if (inGap && d > R - b.r) b.escaping = true;
      let touchingWall = false;
      if (!b.escaping) {
        const impact = collideInsideCircle(b, R);
        touchingWall = Math.hypot(b.x, b.y) >= R - b.r - 0.5;
        if (impact > MIN_IMPACT) {
          ev.push({t, sfx: noteSfx(rng.int(0, 9)), volume: clamp(impact / 1800, 0.15, 0.6), priority: 1});
        }
      }
      for (const [cx, cy] of caps) {
        collideSegment(b, cx, cy, cx, cy, 1, p.ringOmega);
      }

      // --- Escape ----------------------------------------------------------
      if (b.escaping && Math.hypot(b.x, b.y) > R + b.r * 2) {
        escaped++;
        flash = 1;
        ev.push({t, sfx: 'escape', volume: 0.8, priority: 3});
        const r = Math.max(p.minRadius, b.r * p.splitScale);
        const n = Math.max(1, Math.min(3, room()));
        const base = rng.angle();
        for (let k = 0; k < n; k++) {
          const dir = base + (k / 3) * Math.PI * 2;
          born.push(spawn(Math.cos(dir) * 6, Math.sin(dir) * 6, dir, rng.range(550, 800), r, b.hue + (k - 1) * 30));
        }
        continue;
      }

      // --- Crusher arms ----------------------------------------------------
      let crush: {nx: number; ny: number} | null = null;
      for (const [ax, ay, bx, by] of arms) {
        const res = collideSegment(b, ax, ay, bx, by, 1, p.armOmega);
        if (!res) continue;
        const pinched = touchingWall || Math.hypot(b.x, b.y) >= R - b.r - 0.5;
        if (b.immune <= 0 && (pinched || res.impact > p.crushSpeed)) {
          crush = {nx: res.hit.nx, ny: res.hit.ny};
        }
      }
      if (b.escaping) {
        // Already through the gap: let it fly out without hitting the ring again.
      } else {
        collideInsideCircle(b, R); // re-clamp after any arm push
      }
      capSpeed(b, p.maxSpeed);

      if (crush && room() >= 3) {
        crushed++;
        flash = 1;
        ev.push({t, sfx: 'crush', volume: 0.9, priority: 3});
        const r = Math.max(p.minRadius, b.r * p.splitScale);
        const dir = Math.atan2(crush.ny, crush.nx);
        const speed = Math.max(500, Math.hypot(b.vx, b.vy));
        for (let k = -1; k <= 1; k++) {
          const a = dir + k * 0.65;
          born.push(spawn(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r, a, speed, r, b.hue + k * 30));
        }
        continue;
      }
      next.push(b);
    }

    balls = next.concat(born);
    if (born.length > 0) ev.push({t, sfx: 'split', volume: 0.5, priority: 2});
    for (const b of balls) if (!b.escaping) collideInsideCircle(b, R);

    if (!done && balls.length > p.maxBalls - 3) {
      done = true;
      ev.push({t, sfx: 'finish', volume: 1, priority: 10});
    }
    if (balls.length === 0) {
      // Safety net: never let the arena go empty.
      balls.push(spawn(0, 0, rng.angle(), 600, p.ballRadius, p.hue));
    }
  };

  const snapshot = (): FrameSnapshot => {
    const segs: number[] = [];
    for (const s of armSegments()) segs.push(...s.map(r1));
    return {
      arena: {kind: 'circle', r: R, gap: {angle: Math.round(wrapAngle(ringAngle) * 1000) / 1000, half: p.gapHalf}},
      balls: flattenBodies(balls),
      segments: segs,
      flash: r1(flash),
      hud: [
        {label: 'BODIES', value: String(balls.length), accent: true},
        {label: 'ESCAPES', value: String(escaped)},
        {label: 'CRUSHES', value: String(crushed)},
      ],
      done,
      persistentCount: 0,
    };
  };

  return {
    step,
    snapshot,
    drainEvents: () => ev.drain(),
    trailFrames: 6,
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};

/**
 * Rule 1 – "Every bounce shrinks the circle."
 *
 * One to three balls bounce under gravity inside a circular arena. Each wall
 * bounce removes `shrinkPerBounce` px from the arena radius and slightly
 * speeds the ball up. Bounces get faster as the arena tightens, so the clip
 * accelerates into a frantic finale and ends once the arena hugs the balls.
 */
import {
  type Body,
  capSpeed,
  clamp,
  collideBodies,
  collideInsideCircle,
  r1,
  Rng,
} from '../engine/math';
import {
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type SimEvent,
  type Simulation,
  SIM_HZ,
} from '../engine/types';

export const SHRINKING_CIRCLE_RULE: RuleText = {
  index: 1,
  name: 'CONTRACTION',
  line1: 'Each wall impact',
  line2: 'tightens the ring.',
  doneLabel: 'COMPLETE',
};

export interface ShrinkingCircleParams {
  ballCount: number;
  ballRadius: number;
  gravity: number;
  startRadius: number;
  /** px removed from the arena radius per wall bounce (tuned at bake time). */
  shrinkPerBounce: number;
  /** Velocity multiplier applied on each wall bounce. */
  speedBoost: number;
  maxSpeed: number;
  hue: number;
}

export const SHRINKING_CIRCLE_DEFAULTS: ShrinkingCircleParams = {
  ballCount: 1,
  ballRadius: 26,
  gravity: 1500,
  startRadius: 440,
  shrinkPerBounce: 3,
  speedBoost: 1.006,
  maxSpeed: 2600,
  hue: 190,
};

/** Wall impacts below this speed (px/s) are treated as resting contact. */
const MIN_IMPACT = 40;

interface Ball extends Body {
  hue: number;
}

/** Smallest arena radius that still fits n equal balls of radius r. */
const endRadiusFor = (n: number, r: number): number =>
  r * (n <= 1 ? 1.06 : n === 2 ? 2.08 : 2.2);

export const createShrinkingCircle = (
  seed: number,
  params: Partial<ShrinkingCircleParams> = {},
): Simulation => {
  const p: ShrinkingCircleParams = {...SHRINKING_CIRCLE_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const endR = endRadiusFor(p.ballCount, p.ballRadius);

  let R = p.startRadius;
  let t = 0;
  let bounces = 0;
  let flash = 0;
  let done = false;
  let events: SimEvent[] = [];

  const balls: Ball[] = [];
  for (let i = 0; i < p.ballCount; i++) {
    const a = rng.angle();
    const d = rng.range(0, R * 0.4);
    const va = rng.angle();
    const speed = rng.range(450, 750);
    balls.push({
      x: Math.cos(a) * d,
      y: Math.sin(a) * d - R * 0.2,
      vx: Math.cos(va) * speed,
      vy: Math.sin(va) * speed,
      r: p.ballRadius,
      hue: (p.hue + i * 120) % 360,
    });
  }

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 4);
    if (done) return;

    for (const b of balls) {
      b.vy += p.gravity * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) {
        collideBodies(balls[i], balls[j]);
      }
    }
    for (const b of balls) {
      const impact = collideInsideCircle(b, R);
      if (impact < MIN_IMPACT) continue;
      bounces++;
      R = Math.max(endR, R - p.shrinkPerBounce);
      b.vx *= p.speedBoost;
      b.vy *= p.speedBoost;
      capSpeed(b, p.maxSpeed);
      flash = 1;
      events.push({
        t,
        sfx: noteSfx(bounces - 1),
        volume: clamp(impact / 1600, 0.3, 1),
        priority: 1,
      });
    }

    if (R <= endR + 1e-6) {
      done = true;
      flash = 1;
      events.push({t, sfx: 'finish', volume: 1, priority: 10});
      // Settle balls inside the final arena so the held frame is clean.
      for (const b of balls) collideInsideCircle(b, R);
    }
  };

  const snapshot = (): FrameSnapshot => {
    const flat: number[] = [];
    for (const b of balls) flat.push(r1(b.x), r1(b.y), r1(b.r), Math.round(b.hue));
    const speed = Math.max(...balls.map((b) => Math.hypot(b.vx, b.vy)));
    return {
      arena: {kind: 'circle', r: r1(R)},
      balls: flat,
      segments: [],
      flash: r1(flash),
      hud: [
        {label: 'IMPACTS', value: String(bounces)},
        {label: 'RADIUS PX', value: String(Math.round(R)), accent: true},
        {label: 'VELOCITY', value: done ? '0' : String(Math.round(speed))},
      ],
      done,
      persistentCount: 0,
    };
  };

  return {
    step,
    snapshot,
    drainEvents: () => {
      const out = events;
      events = [];
      return out;
    },
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};

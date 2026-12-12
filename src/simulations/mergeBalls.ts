/**
 * Rule 15 – Merge: "Every touch merges, until one remains."
 *
 * A swarm of small balls drifts in zero gravity inside a circular arena. Any
 * two balls that touch merge into one: their areas add up, the new ball sits
 * at their area-weighted centre and keeps their combined momentum. Bigger
 * balls sweep up more of the arena, so merges chain into cascades until a
 * single ball is left – the rule's finish. Colour follows size: every doubling
 * of mass shifts the hue.
 *
 * Each ball's speed is re-set after a merge to a size-dependent cruise speed
 * that grows with the radius: a big ball sweeps a wider path and moves faster,
 * which keeps every ball's merge rate roughly constant. The count then halves
 * at a steady pace instead of collapsing at the start and stalling at the end.
 * Billiards in a circle are perfectly regular (every bounce keeps its angle),
 * so the last few balls could circle forever without meeting; each wall
 * bounce therefore turns the ball by a small seeded random angle.
 * Pairs are found with the grid broad-phase from common.ts.
 */
import {clamp, collideInsideCircle, r1, Rng} from '../engine/math';
import {
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {EventBuffer, flattenBodies, forEachNearbyPair} from './common';

export const MERGE_BALLS_RULE: RuleText = {
  lead: 'Every touch merges,',
  punch: 'until one remains.',
};

export interface MergeBallsParams {
  arenaRadius: number;
  count: number;
  ballRadius: number;
  /** Cruise speed of a starting-size ball (px/s) – tuned at bake time. */
  speed: number;
  /** Cruise speed ∝ (r / r0)^sizeGrowth: big balls move faster. */
  sizeGrowth: number;
  /** Hue shift per doubling of mass. */
  hueStep: number;
  /** Max random turn on each wall bounce (degrees). */
  wallJitter: number;
  hue: number;
}

export const MERGE_BALLS_DEFAULTS: MergeBallsParams = {
  arenaRadius: 470,
  count: 200,
  ballRadius: 8,
  speed: 35,
  sizeGrowth: 1,
  hueStep: 42,
  wallJitter: 18,
  hue: 0,
};

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  hue: number;
  alive: boolean;
}

export const createMergeBalls = (seed: number, params: Partial<MergeBallsParams> = {}): Simulation => {
  const p: MergeBallsParams = {...MERGE_BALLS_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const R = p.arenaRadius;
  const ev = new EventBuffer();
  const a0 = p.ballRadius * p.ballRadius;
  const hueFor = (r: number) => p.hue + Math.log2((r * r) / a0) * p.hueStep;
  const cruise = (r: number) => p.speed * Math.pow(r / p.ballRadius, p.sizeGrowth);

  let t = 0;
  let flash = 0;
  let merges = 0;
  let done = false;
  let balls: Ball[] = [];

  // Scatter the swarm without overlaps (seeded rejection sampling).
  for (let tries = 0; balls.length < p.count && tries < p.count * 200; tries++) {
    const a = rng.angle();
    const d = Math.sqrt(rng.float()) * (R - p.ballRadius - 4);
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d;
    if (balls.some((b) => (b.x - x) ** 2 + (b.y - y) ** 2 < (2 * p.ballRadius + 3) ** 2)) continue;
    const dir = rng.angle();
    const v = cruise(p.ballRadius) * rng.range(0.7, 1.3);
    balls.push({x, y, vx: Math.cos(dir) * v, vy: Math.sin(dir) * v, r: p.ballRadius, hue: p.hue, alive: true});
  }

  const merge = (a: Ball, b: Ball) => {
    const ma = a.r * a.r;
    const mb = b.r * b.r;
    const m = ma + mb;
    a.x = (a.x * ma + b.x * mb) / m;
    a.y = (a.y * ma + b.y * mb) / m;
    let vx = (a.vx * ma + b.vx * mb) / m;
    let vy = (a.vy * ma + b.vy * mb) / m;
    a.r = Math.sqrt(m);
    // Keep the combined direction, but cruise at the speed for the new size.
    const s = Math.hypot(vx, vy);
    if (s < 1e-6) {
      const dir = rng.angle();
      vx = Math.cos(dir);
      vy = Math.sin(dir);
    } else {
      vx /= s;
      vy /= s;
    }
    const v = cruise(a.r);
    a.vx = vx * v;
    a.vy = vy * v;
    a.hue = hueFor(a.r);
    b.alive = false;
    merges++;
    flash = Math.max(flash, clamp(a.r / 120, 0.15, 0.8));
    const level = Math.log2(m / a0);
    ev.push({t, sfx: noteSfx(Math.round(14 - level * 1.8)), volume: clamp(0.3 + level * 0.07, 0.3, 0.85), priority: 1 + level / 4});
  };

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 2.5);
    let maxR = 0;
    const jitter = (p.wallJitter * Math.PI) / 180;
    for (const b of balls) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (collideInsideCircle(b, R) > 0) {
        const a = rng.range(-jitter, jitter);
        const c = Math.cos(a);
        const s = Math.sin(a);
        const vx = b.vx * c - b.vy * s;
        const vy = b.vx * s + b.vy * c;
        // Only keep the turn if it still points back into the arena.
        if (vx * b.x + vy * b.y < 0) {
          b.vx = vx;
          b.vy = vy;
        }
      }
      maxR = Math.max(maxR, b.r);
    }
    forEachNearbyPair(balls, maxR * 2 + 1, (a, b) => {
      if (!a.alive || !b.alive) return;
      const minD = a.r + b.r;
      if ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 < minD * minD) merge(a, b);
    });
    balls = balls.filter((b) => b.alive);
    // A grown ball may now poke outside the arena.
    for (const b of balls) {
      if (b.r >= R) b.r = R - 1;
      collideInsideCircle(b, R);
    }

    if (!done && balls.length === 1) {
      done = true;
      flash = 1;
      ev.push({t, sfx: 'finish', volume: 1, priority: 10});
    }
  };

  const snapshot = (): FrameSnapshot => ({
    arena: {kind: 'circle', r: R},
    balls: flattenBodies(balls),
    segments: [],
    flash: r1(flash),
    hud: [
      {label: 'BALLS', value: String(balls.length), accent: true},
      {label: 'MERGES', value: String(merges)},
    ],
    done,
    persistentCount: 0,
  });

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

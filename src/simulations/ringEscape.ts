/**
 * Rule 16 – Ring Escape: "Slip through the gap, shatter the ring."
 *
 * A ball zips in straight lines inside a nest of concentric rings. Every ring
 * spins (alternating direction, outer rings a little faster) and has one gap.
 * When the ball slips into the innermost ring's gap, that ring shatters into
 * fading shards and the ball is free inside the next one, a little faster.
 * The rule completes when the last ring breaks.
 *
 * The ball hunts the gap: on every bounce it weighs its mirror reflection
 * against other directions (never grazing the wall) by how close the next
 * wall contact lands to where the spinning gap will be by then, with a
 * preference for the natural bounce. That keeps the escapes rhythmic instead
 * of leaving them to pure luck.
 *
 * The ball only ever touches the innermost unbroken ring: its inner surface
 * and the two rounded ends of its gap. Reaching the ring line inside the
 * clean part of the opening counts as slipping through. Shards are decorative
 * bodies with a short life; hard cap on shards alive at once: `maxShards`.
 */
import {clamp, collideInsideCircle, r1, Rng, wrapAngle} from '../engine/math';
import {
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {EventBuffer} from './common';

export const RING_ESCAPE_RULE: RuleText = {
  lead: 'Slip through the gap,',
  punch: 'shatter the ring.',
};

export interface RingEscapeParams {
  arenaRadius: number;
  rings: number;
  innerRadius: number;
  ringSpacing: number;
  ringThickness: number;
  /** Clean passing window of every gap (degrees); each gap also has room for the ball. */
  gapDegrees: number;
  /** Base ring spin (rad/s). */
  ringSpin: number;
  /** Extra spin per ring outward (fraction of the base). */
  spinGrowth: number;
  ballRadius: number;
  /** Starting ball speed (px/s) – tuned at bake time. */
  speed: number;
  /** Speed multiplier each time a ring breaks. */
  escapeBoost: number;
  /**
   * How strongly a bounce prefers its natural mirror direction over aiming at
   * the gap (radians of extra miss per radian of deviation).
   */
  aimStubbornness: number;
  shardsPerRing: number;
  shardLife: number;
  maxShards: number;
  hue: number;
}

export const RING_ESCAPE_DEFAULTS: RingEscapeParams = {
  arenaRadius: 470,
  rings: 12,
  innerRadius: 62,
  ringSpacing: 33,
  ringThickness: 7,
  gapDegrees: 24,
  ringSpin: 1.1,
  spinGrowth: 0.06,
  ballRadius: 10,
  speed: 420,
  escapeBoost: 1.12,
  aimStubbornness: 1.2,
  shardsPerRing: 22,
  shardLife: 1.1,
  maxShards: 140,
  hue: 0,
};

interface Ring {
  r: number;
  gap: number;
  half: number;
  omega: number;
  hue: number;
}

interface Shard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r0: number;
  age: number;
  hue: number;
}

const SHARD_GRAVITY = 700;
/** Bounces may leave within ±60° of the inward normal (no grazing), sampled in 13 steps. */
const AIM_CONE = Math.PI / 3;
const AIM_STEPS = 13;

export const createRingEscape = (seed: number, params: Partial<RingEscapeParams> = {}): Simulation => {
  const p: RingEscapeParams = {...RING_ESCAPE_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const R = p.arenaRadius;
  const ev = new EventBuffer();
  const cap = p.ringThickness / 2;
  const window = (p.gapDegrees * Math.PI) / 360; // half-width of the clean window

  let t = 0;
  let flash = 0;
  let done = false;
  let speed = p.speed;

  const rings: Ring[] = Array.from({length: p.rings}, (_, k) => {
    const r = p.innerRadius + k * p.ringSpacing;
    return {
      r,
      gap: rng.angle(),
      half: (p.ballRadius + cap) / r + window,
      omega: p.ringSpin * (1 + p.spinGrowth * k) * (k % 2 === 0 ? 1 : -1),
      hue: p.hue + (k * 330) / Math.max(1, p.rings - 1),
    };
  });
  /** Index of the innermost unbroken ring. */
  let current = 0;

  const dir0 = rng.angle();
  const ball = {x: 0, y: 0, vx: Math.cos(dir0) * speed, vy: Math.sin(dir0) * speed, r: p.ballRadius, hue: p.hue + 180};
  let shards: Shard[] = [];

  const setDirection = (ux: number, uy: number) => {
    const l = Math.hypot(ux, uy) || 1;
    ball.vx = (ux / l) * speed;
    ball.vy = (uy / l) * speed;
  };

  /**
   * After a bounce off `ring` at contact radius rho, choose the outgoing
   * direction: the mirror bounce, or any direction within ±AIM_CONE of the
   * inward normal, scored by how close its next contact lands to where the
   * spinning gap will be at that moment, plus a mild penalty for straying
   * from the mirror bounce (so most bounces still look natural).
   */
  const aim = (ring: Ring, mx: number, my: number) => {
    const mirror = Math.atan2(my, mx);
    const normal = Math.atan2(-ball.y, -ball.x);
    let bestA = mirror;
    let bestScore = Infinity;
    for (let k = -1; k < AIM_STEPS; k++) {
      const a = k < 0 ? mirror : normal - AIM_CONE + (k / (AIM_STEPS - 1)) * 2 * AIM_CONE;
      if (Math.abs(wrapAngle(a - normal)) > AIM_CONE + 1e-9) continue;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const along = -2 * (ball.x * ux + ball.y * uy); // chord length to the next contact
      const hitA = Math.atan2(ball.y + uy * along, ball.x + ux * along);
      const gapThen = ring.gap + ring.omega * (along / speed);
      const score = Math.abs(wrapAngle(hitA - gapThen)) + p.aimStubbornness * Math.abs(wrapAngle(a - mirror));
      if (score < bestScore) {
        bestScore = score;
        bestA = a;
      }
    }
    setDirection(Math.cos(bestA), Math.sin(bestA));
  };

  const shatter = (ring: Ring, k: number) => {
    flash = 1;
    ev.push({t, sfx: 'split', volume: clamp(0.55 + k * 0.04, 0.55, 1), priority: 4});
    for (let i = 0; i < p.shardsPerRing; i++) {
      // Shards come from the solid part of the ring, flung outward.
      const a = ring.gap + ring.half + ((i + 0.5) / p.shardsPerRing) * (2 * Math.PI - 2 * ring.half);
      const out = rng.range(120, 380);
      const tang = ring.omega * ring.r;
      shards.push({
        x: Math.cos(a) * ring.r,
        y: Math.sin(a) * ring.r,
        vx: Math.cos(a) * out - Math.sin(a) * tang,
        vy: Math.sin(a) * out + Math.cos(a) * tang,
        r0: rng.range(2.5, 5),
        age: 0,
        hue: ring.hue,
      });
    }
    if (shards.length > p.maxShards) shards = shards.slice(shards.length - p.maxShards);
  };

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 2.5);
    for (const ring of rings) ring.gap = wrapAngle(ring.gap + ring.omega * dt);

    // --- Ball ------------------------------------------------------------------
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    if (current < rings.length) {
      const ring = rings[current];
      const rho = ring.r - cap - ball.r; // contact radius for the ball's centre
      const d = Math.hypot(ball.x, ball.y) || 1e-6;
      const off = wrapAngle(Math.atan2(ball.y, ball.x) - ring.gap);

      if ((d >= rho && Math.abs(off) < window) || d - ball.r > ring.r + cap) {
        // Slipping into the opening: the ring shatters and the ball speeds up.
        shatter(ring, current);
        current++;
        speed *= p.escapeBoost;
        setDirection(ball.vx, ball.vy);
        if (current >= rings.length && !done) {
          done = true;
          ev.push({t, sfx: 'finish', volume: 1, priority: 10});
        }
      } else if (d >= rho && Math.abs(off) >= ring.half) {
        // Inner surface of the ring: mirror bounce, then aim for the gap.
        ball.x *= rho / d;
        ball.y *= rho / d;
        const nx = -ball.x / rho;
        const ny = -ball.y / rho;
        const vn = ball.vx * nx + ball.vy * ny;
        if (vn < 0) {
          aim(ring, ball.vx - 2 * vn * nx, ball.vy - 2 * vn * ny);
          ev.push({t, sfx: noteSfx(14 - current), volume: 0.45, priority: 2});
        }
      } else {
        // Rounded ends of the gap.
        for (const side of [1, -1]) {
          const ea = ring.gap + side * ring.half;
          const ex = Math.cos(ea) * ring.r;
          const ey = Math.sin(ea) * ring.r;
          const ox = ball.x - ex;
          const oy = ball.y - ey;
          const od = Math.hypot(ox, oy);
          const minD = ball.r + cap;
          if (od < minD && od > 1e-6) {
            const nx = ox / od;
            const ny = oy / od;
            ball.x = ex + nx * minD;
            ball.y = ey + ny * minD;
            const vn = ball.vx * nx + ball.vy * ny;
            if (vn < 0) {
              setDirection(ball.vx - 2 * vn * nx, ball.vy - 2 * vn * ny);
              ev.push({t, sfx: 'clink', volume: 0.4, priority: 2});
            }
          }
        }
      }
    } else if (collideInsideCircle(ball, R) > 0) {
      setDirection(ball.vx, ball.vy);
      ev.push({t, sfx: noteSfx(2), volume: 0.4, priority: 2});
    }

    // --- Shards: fly, fall, fade -------------------------------------------------
    for (const sh of shards) {
      sh.age += dt;
      sh.vy += SHARD_GRAVITY * dt;
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
    }
    shards = shards.filter((sh) => sh.age < p.shardLife && Math.hypot(sh.x, sh.y) < R + 40);
  };

  const snapshot = (): FrameSnapshot => {
    const balls: number[] = [];
    for (const sh of shards) {
      const k = 1 - sh.age / p.shardLife;
      balls.push(r1(sh.x), r1(sh.y), r1(sh.r0 * k), Math.round(((sh.hue % 360) + 360) % 360));
    }
    balls.push(r1(ball.x), r1(ball.y), ball.r, Math.round(((ball.hue % 360) + 360) % 360));
    const ringData: number[] = [];
    for (let k = current; k < rings.length; k++) {
      const ring = rings[k];
      ringData.push(ring.r, Math.round(ring.gap * 1e4) / 1e4, Math.round(ring.half * 1e4) / 1e4, Math.round(ring.hue % 360), p.ringThickness);
    }
    return {
      arena: {kind: 'circle', r: R},
      balls,
      segments: [],
      flash: r1(flash),
      hud: [{label: 'RINGS', value: String(rings.length - current), accent: true}],
      done,
      persistentCount: 0,
      rings: ringData,
    };
  };

  return {
    step,
    snapshot,
    drainEvents: () => ev.drain(),
    trailFrames: 8,
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};

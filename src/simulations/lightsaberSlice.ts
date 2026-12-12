/**
 * Rule 07 – Beam Cut: "Every slice splits the orb in two."
 *
 * Glowing orbs fall and bounce inside a circular arena while a double-bladed
 * energy beam rotates through the centre. ANY contact with the beam (blade or
 * hilt) slices the orb into two halves, one on each side of the blade, pushed
 * apart and carried along with the blade so they are clear of it. There is no
 * immunity and nothing is deflected: pieces keep shrinking down to
 * `minRadius` and still split on every touch.
 *
 * Hard cap: when the orb count reaches `maxBalls` the rule is complete and the
 * beam powers down (retracts into the hilt): nothing splits any more, so
 * per-frame body counts stay bounded, and the hilt turns solid so no orb ever
 * passes through the saber. The beam's spin rate sets the pace and
 * is tuned at bake time.
 */
import {type Body, capSpeed, circleSegment, clamp, collideInsideCircle, r1, rotationalVelocity, Rng} from '../engine/math';
import {
  BAR_BEAM,
  BAR_SOLID,
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {EventBuffer, flattenBodies} from './common';

export const LIGHTSABER_SLICE_RULE: RuleText = {
  lead: 'Every slice',
  punch: 'splits the orb in two.',
};

export interface LightsaberSliceParams {
  arenaRadius: number;
  startBalls: number;
  ballRadius: number;
  /** Pieces never get smaller than this (they still split). */
  minRadius: number;
  /** Piece radius = parent radius * splitScale (≈1/√2 keeps total area). */
  splitScale: number;
  gravity: number;
  /** Beam angular speed (rad/s) – tuned at bake time (sets the pace). */
  beamOmega: number;
  /** Half-length of the double-bladed beam as a fraction of the arena radius. */
  beamReach: number;
  beamWidth: number;
  beamHue: number;
  /** Separation speed given to the two halves (px/s). */
  sliceKick: number;
  /** Seconds the beam takes to retract once the cap is reached. */
  powerDownSeconds: number;
  maxBalls: number;
  maxSpeed: number;
  hue: number;
}

export const LIGHTSABER_SLICE_DEFAULTS: LightsaberSliceParams = {
  arenaRadius: 460,
  startBalls: 1,
  ballRadius: 46,
  minRadius: 4.5,
  splitScale: 0.74,
  gravity: 150,
  beamOmega: 0.8,
  beamReach: 0.94,
  beamWidth: 14,
  beamHue: 275,
  sliceKick: 260,
  powerDownSeconds: 0.6,
  maxBalls: 256,
  maxSpeed: 1800,
  hue: 150,
};

const MIN_WALL_IMPACT = 120;
/** Half-length of the hilt at the beam's centre (it cuts too). */
const HILT_HALF = 34;
const HILT_WIDTH = 22;
/** Bounce off the (powered-down) saber once the cap is reached. */
const SOLID_RESTITUTION = 0.5;

interface Ball extends Body {
  hue: number;
}

export const createLightsaberSlice = (
  seed: number,
  params: Partial<LightsaberSliceParams> = {},
): Simulation => {
  const p: LightsaberSliceParams = {...LIGHTSABER_SLICE_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const R = p.arenaRadius;
  const fullReach = R * p.beamReach;
  const ev = new EventBuffer();

  let t = 0;
  let angle = rng.angle();
  let flash = 0;
  let slices = 0;
  let done = false;
  let doneAt = 0;
  let balls: Ball[] = [];

  for (let i = 0; i < p.startBalls; i++) {
    const a = rng.angle();
    const d = rng.range(R * 0.3, R * 0.6);
    const dir = rng.angle();
    const speed = rng.range(300, 600);
    balls.push({
      x: Math.cos(a) * d,
      y: Math.sin(a) * d,
      vx: Math.cos(dir) * speed,
      vy: Math.sin(dir) * speed,
      r: p.ballRadius,
      hue: p.hue + i * 60,
    });
  }

  /** Current blade half-length: full until done, then it retracts into the hilt. */
  const reach = (): number => {
    if (!done) return fullReach;
    const k = clamp((t - doneAt) / p.powerDownSeconds, 0, 1);
    return fullReach * (1 - k * k * (3 - 2 * k));
  };

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 4);
    angle += p.beamOmega * dt;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    // Contact zone: blade (or just the hilt once it has powered down) plus its half-width.
    const L = Math.max(reach(), HILT_HALF);
    const halfW = (done ? HILT_WIDTH : Math.max(p.beamWidth, HILT_WIDTH)) / 2;
    const ax = -ux * L;
    const ay = -uy * L;
    const bx = ux * L;
    const by = uy * L;
    const next: Ball[] = [];
    /** Live orb count, including the ones not processed yet this step. */
    let count = balls.length;

    for (const b of balls) {
      b.vy += p.gravity * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      const impact = collideInsideCircle(b, R);
      if (impact > MIN_WALL_IMPACT) {
        ev.push({
          t,
          sfx: noteSfx(14 - Math.floor((b.r - p.minRadius) / 2.6)),
          volume: clamp(impact / 2000, 0.12, 0.45),
          priority: 1,
        });
      }

      const hit = circleSegment(b.x, b.y, b.r + halfW, ax, ay, bx, by);
      if (hit && done) {
        // Cap reached: nothing splits any more, but nothing passes through the
        // saber either – the retracting blade and the hilt are solid.
        b.x += hit.nx * hit.depth;
        b.y += hit.ny * hit.depth;
        const w = rotationalVelocity(hit.cx, hit.cy, p.beamOmega);
        const vn = (b.vx - w.x) * hit.nx + (b.vy - w.y) * hit.ny;
        if (vn < 0) {
          b.vx -= (1 + SOLID_RESTITUTION) * vn * hit.nx;
          b.vy -= (1 + SOLID_RESTITUTION) * vn * hit.ny;
        }
      }
      if (!hit || done) {
        capSpeed(b, p.maxSpeed);
        next.push(b);
        continue;
      }

      // --- Any contact: cut in two, one half on each side of the blade ------
      const childR = Math.max(p.minRadius, b.r * p.splitScale);
      // Along-blade position of the contact, clamped to the blade.
      const along = clamp(b.x * ux + b.y * uy, -L, L);
      const px = ux * along;
      const py = uy * along;
      // Blade normal (perpendicular to the blade, pointing to the ball's side).
      let nx = -uy;
      let ny = ux;
      if ((b.x - px) * nx + (b.y - py) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      const w = rotationalVelocity(px, py, p.beamOmega);
      const clearance = childR + halfW + 1.5;
      slices++;
      flash = 1;
      ev.push({t, sfx: 'slice', volume: clamp(0.45 + b.r / 70, 0.45, 1), priority: 3});
      for (const side of [1, -1]) {
        const piece: Ball = {
          x: px + nx * side * clearance,
          y: py + ny * side * clearance,
          // Ride with the blade and push away from it, so neither half is re-cut at once.
          vx: b.vx * 0.5 + w.x + nx * side * p.sliceKick,
          vy: b.vy * 0.5 + w.y + ny * side * p.sliceKick,
          r: childR,
          hue: b.hue + side * 28,
        };
        collideInsideCircle(piece, R);
        capSpeed(piece, p.maxSpeed);
        next.push(piece);
      }
      count++;
      if (count >= p.maxBalls) {
        // Cap reached: complete the rule and power the beam down right away.
        done = true;
        doneAt = t;
        ev.push({t, sfx: 'finish', volume: 1, priority: 10});
      }
    }
    balls = next;
  };

  const snapshot = (): FrameSnapshot => {
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const L = reach();
    const bars: number[] = [];
    if (L > HILT_HALF) {
      bars.push(r1(-ux * L), r1(-uy * L), r1(ux * L), r1(uy * L), p.beamWidth, BAR_BEAM, p.beamHue);
    }
    // Hilt drawn over the blade's centre.
    bars.push(r1(-ux * HILT_HALF), r1(-uy * HILT_HALF), r1(ux * HILT_HALF), r1(uy * HILT_HALF), HILT_WIDTH, BAR_SOLID, 0);
    return {
      arena: {kind: 'circle', r: R},
      balls: flattenBodies(balls),
      segments: [],
      flash: r1(flash),
      hud: [
        {label: 'PIECES', value: String(balls.length), accent: true},
        {label: 'SLICES', value: String(slices)},
      ],
      done,
      persistentCount: 0,
      bars,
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

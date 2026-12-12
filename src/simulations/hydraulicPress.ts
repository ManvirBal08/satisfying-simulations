/**
 * Rule 08 – Press Cycle: "Crushed balls burst into three."
 *
 * Balls rest in a rectangular chamber under a full-width hydraulic plate. The
 * plate cycles: rest → slam all the way down to the floor → dwell → retract.
 * Every ball the plate touches on the way down (and anything left when it hits
 * the floor) is crushed, so every stroke crushes every ball. Each crushed
 * ball bursts into three smaller pieces, which are trapped under the plate
 * until it lifts clear of them and then erupt upward and outward. The count
 * triples each stroke: 1 → 3 → 9 → … until the next stroke would pass the hard
 * cap `maxBalls`; the rule is then complete and the press parks at the top.
 *
 * Ball-vs-ball contacts use the grid broad-phase from common.ts with a cell
 * size that follows the largest ball, so dense piles of small pieces stay cheap.
 */
import {type Body, capSpeed, clamp, r1, Rng} from '../engine/math';
import {
  BAR_SOLID,
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {collideAllBodies, EventBuffer, flattenBodies} from './common';

export const HYDRAULIC_PRESS_RULE: RuleText = {
  lead: 'Crushed balls',
  punch: 'burst into three.',
};

export interface HydraulicPressParams {
  /** Chamber half-width / half-height (px). */
  halfWidth: number;
  halfHeight: number;
  startBalls: number;
  ballRadius: number;
  /** Piece radius = parent radius * splitScale. */
  splitScale: number;
  gravity: number;
  /** Seconds per full press cycle (sets the pace). */
  pressPeriod: number;
  /** Plate bottom surface at rest, measured down from the chamber top. */
  restDepth: number;
  plateThickness: number;
  /** Upward speed of erupting pieces (px/s). */
  burstUp: number;
  /** Sideways speed of the outer two pieces (px/s). */
  burstSide: number;
  wallRestitution: number;
  ballRestitution: number;
  /** Hard cap: the press stops before a stroke that would exceed it. */
  maxBalls: number;
  maxSpeed: number;
  hue: number;
  /** Hue added per generation (each crush), so colour drifts as pieces shrink. */
  burstHueStep: number;
}

export const HYDRAULIC_PRESS_DEFAULTS: HydraulicPressParams = {
  halfWidth: 420,
  halfHeight: 470,
  startBalls: 1,
  ballRadius: 64,
  splitScale: 0.7,
  gravity: 1500,
  pressPeriod: 2.7,
  restDepth: 150,
  plateThickness: 34,
  burstUp: 900,
  burstSide: 340,
  wallRestitution: 0.6,
  ballRestitution: 0.5,
  maxBalls: 2187,
  maxSpeed: 2400,
  hue: 0,
  burstHueStep: 30,
};

/** Fractions of the cycle: a short hold at rest, slam, dwell on the floor, then retract. */
const PHASE_SLAM_START = 0.16;
const PHASE_SLAM_END = 0.34;
const PHASE_DWELL_END = 0.4;
const MIN_WALL_IMPACT = 260;
/** Seconds into the clip of the first slam. */
const FIRST_SLAM = 0.9;

interface Ball extends Body {
  hue: number;
}

/** A piece waiting under the plate for it to lift clear. */
interface Pending extends Ball {
  release: number;
}

/** Fast off the floor, gentle into the top: the plate gets out of the way of the burst. */
const easeOut = (s: number) => 1 - Math.pow(1 - s, 3);

export const createHydraulicPress = (
  seed: number,
  params: Partial<HydraulicPressParams> = {},
): Simulation => {
  const p: HydraulicPressParams = {...HYDRAULIC_PRESS_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const ev = new EventBuffer();
  const hw = p.halfWidth;
  const hh = p.halfHeight;
  const restY = -hh + p.restDepth;
  const floorY = hh;
  /** Start part-way into the rest phase so the first slam lands at FIRST_SLAM seconds. */
  const phaseOffset = Math.max(0, PHASE_SLAM_START - FIRST_SLAM / p.pressPeriod);
  /** Strokes that fit under the cap: start × 3^n ≤ maxBalls. */
  let strokesTotal = 0;
  while (p.startBalls * Math.pow(3, strokesTotal + 1) <= p.maxBalls) strokesTotal++;

  let t = 0;
  let flash = 0;
  let presses = 0;
  let crushes = 0;
  let done = false;
  let plateY = restY; // y of the plate's bottom (striking) surface
  let atBottom = false;
  let balls: Ball[] = [];
  let pending: Pending[] = [];

  for (let i = 0; i < p.startBalls; i++) {
    balls.push({
      x: p.startBalls === 1 ? rng.range(-hw * 0.2, hw * 0.2) : rng.range(-hw + p.ballRadius, hw - p.ballRadius),
      y: rng.range(restY + p.ballRadius + 120, hh - p.ballRadius - 120),
      vx: rng.range(-250, 250),
      vy: rng.range(-200, 100),
      r: p.ballRadius,
      hue: p.hue + i * 12,
    });
  }

  const plateAt = (time: number): number => {
    const cycles = time / p.pressPeriod + phaseOffset;
    // After the last stroke the press parks at the top.
    if (Math.floor(cycles) >= strokesTotal) return restY;
    const u = cycles % 1;
    if (u < PHASE_SLAM_START) return restY;
    if (u < PHASE_SLAM_END) {
      const s = (u - PHASE_SLAM_START) / (PHASE_SLAM_END - PHASE_SLAM_START);
      return restY + (floorY - restY) * s * s; // accelerating slam
    }
    if (u < PHASE_DWELL_END) return floorY;
    const s = (u - PHASE_DWELL_END) / (1 - PHASE_DWELL_END);
    return floorY + (restY - floorY) * easeOut(s);
  };

  /** Crush one ball: three smaller pieces wait under the plate where it was. */
  const crush = (b: Ball) => {
    crushes++;
    flash = Math.max(flash, 0.7);
    ev.push({t, sfx: 'crush', volume: clamp(0.35 + b.r / 80, 0.35, 1), priority: 3});
    const childR = b.r * p.splitScale;
    for (let k = -1; k <= 1; k++) {
      const x = clamp(b.x + k * childR * 1.05, -hw + childR, hw - childR);
      const y = Math.min(b.y, hh - childR);
      pending.push({
        x,
        y,
        vx: k * p.burstSide * rng.range(0.6, 1.1) + rng.range(-60, 60),
        vy: -p.burstUp * rng.range(0.55, 1.15),
        r: childR,
        hue: b.hue + p.burstHueStep + k * 10,
        // Erupt once the plate's bottom is above the piece's top.
        release: y - childR - 2,
      });
    }
  };

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 3);
    const prevPlate = plateY;
    plateY = plateAt(t);
    const plateVy = (plateY - prevPlate) / dt;
    const descending = plateVy > 0;

    const reachedBottom = plateY >= floorY - 0.01;
    if (reachedBottom && !atBottom) {
      presses++;
      flash = 1;
      ev.push({t, sfx: 'press', volume: 1, priority: 4});
    }
    atBottom = reachedBottom;

    // --- Pieces erupt once the plate has lifted clear of them ---------------
    if (pending.length > 0 && !descending && !reachedBottom) {
      const still: Pending[] = [];
      let released = 0;
      for (const q of pending) {
        if (plateY <= q.release) {
          balls.push({x: q.x, y: q.y, vx: q.vx, vy: q.vy, r: q.r, hue: q.hue});
          released++;
        } else {
          still.push(q);
        }
      }
      pending = still;
      if (released > 0) {
        ev.push({t, sfx: noteSfx(4 + presses * 2 + (released % 3)), volume: 0.5, priority: 2});
      }
      if (!done && pending.length === 0 && presses >= strokesTotal) {
        done = true;
        flash = 1;
        ev.push({t, sfx: 'finish', volume: 1, priority: 10});
      }
    }

    for (const b of balls) {
      b.vy += p.gravity * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
    let maxR = 1;
    for (const b of balls) maxR = Math.max(maxR, b.r);
    collideAllBodies(balls, maxR * 2 + 2, undefined, p.ballRestitution);

    const next: Ball[] = [];
    for (const b of balls) {
      // --- Chamber walls & floor ------------------------------------------
      let wallImpact = 0;
      if (b.x < -hw + b.r && b.vx < 0) {
        wallImpact = Math.max(wallImpact, -b.vx);
        b.vx = -b.vx * p.wallRestitution;
      } else if (b.x > hw - b.r && b.vx > 0) {
        wallImpact = Math.max(wallImpact, b.vx);
        b.vx = -b.vx * p.wallRestitution;
      }
      b.x = clamp(b.x, -hw + b.r, hw - b.r);
      if (b.y > hh - b.r) {
        if (b.vy > 0) {
          wallImpact = Math.max(wallImpact, b.vy);
          b.vy = -b.vy * p.wallRestitution;
        }
        b.y = hh - b.r;
      }
      if (wallImpact > MIN_WALL_IMPACT) {
        ev.push({t, sfx: noteSfx(12 - Math.floor(b.r / 6)), volume: clamp(wallImpact / 2500, 0.1, 0.35), priority: 1});
      }

      // --- Plate: crushes everything it touches on the way down -----------
      if (b.y - b.r < plateY) {
        if (descending || reachedBottom) {
          crush(b);
          continue;
        }
        // Resting or lifting plate: just a ceiling.
        b.y = Math.min(plateY + b.r, hh - b.r);
        if (b.vy < plateVy) b.vy = plateVy + (plateVy - b.vy) * p.wallRestitution;
      }
      capSpeed(b, p.maxSpeed);
      next.push(b);
    }
    balls = next;
  };

  const snapshot = (): FrameSnapshot => {
    const plateMid = r1(plateY - p.plateThickness / 2);
    return {
      arena: {kind: 'rect', hw, hh},
      balls: flattenBodies(balls),
      segments: [],
      flash: r1(flash),
      hud: [
        {label: 'BODIES', value: String(balls.length + pending.length), accent: true},
        {label: 'PRESSES', value: String(presses)},
        {label: 'CRUSHED', value: String(crushes)},
      ],
      done,
      persistentCount: 0,
      bars: [
        // Piston rod from above the chamber down to the plate, then the plate itself.
        0, -hh - 130, 0, r1(plateY - p.plateThickness), 46, BAR_SOLID, 0,
        -hw + 4, plateMid, hw - 4, plateMid, p.plateThickness, BAR_SOLID, 0,
      ],
    };
  };

  return {
    step,
    snapshot,
    drainEvents: () => ev.drain(),
    trailFrames: 4,
    // Hundreds of small bright pieces: a softer glow keeps them readable.
    bloom: 0.55,
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};

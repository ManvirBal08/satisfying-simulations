/**
 * Rule 08 – Press Cycle: "Crushed balls burst into three."
 *
 * Balls pile up in a rectangular chamber. A hydraulic plate cycles from the
 * top: rest → slam down → dwell → retract. Any ball the plate strikes while
 * descending bursts into three smaller sparks sprayed sideways; balls
 * already at the minimum size are launched instead. Population is capped at
 * `maxBalls` (at the cap, struck balls are launched rather than split).
 *
 * Ball-vs-ball contacts use the grid broad-phase from common.ts, so dense
 * piles stay cheap. The plate never descends closer than `minGap` to the
 * floor, so the smallest pieces always fit underneath it.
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
  minRadius: number;
  /** Piece radius = parent radius * splitScale. */
  splitScale: number;
  gravity: number;
  /** Seconds per full press cycle – tuned at bake time. */
  pressPeriod: number;
  /** Plate bottom surface at rest, measured down from the chamber top. */
  restDepth: number;
  /** Closest the plate gets to the floor (px). */
  minGap: number;
  plateThickness: number;
  /** Plate speed (px/s) above which a contact counts as a strike. */
  strikeSpeed: number;
  /** Sideways speed given to split pieces / launched balls (px/s). */
  launchSpeed: number;
  wallRestitution: number;
  ballRestitution: number;
  maxBalls: number;
  maxSpeed: number;
  hue: number;
  /** Hue step between the starting balls. */
  startHueStep: number;
  /**
   * Hue of burst sparks. Negative: inherit the parent's hue (±40 per piece);
   * otherwise every piece gets sparkHue + k*30 (k = -1, 0, 1).
   */
  sparkHue: number;
}

export const HYDRAULIC_PRESS_DEFAULTS: HydraulicPressParams = {
  halfWidth: 420,
  halfHeight: 470,
  startBalls: 8,
  ballRadius: 34,
  minRadius: 7,
  splitScale: 0.66,
  gravity: 1500,
  pressPeriod: 2.4,
  restDepth: 150,
  minGap: 72,
  plateThickness: 34,
  strikeSpeed: 220,
  launchSpeed: 900,
  wallRestitution: 0.72,
  ballRestitution: 0.6,
  maxBalls: 180,
  maxSpeed: 2400,
  hue: 200,
  startHueStep: 45,
  sparkHue: -1,
};

/** Fractions of the cycle: hold at rest, slam, dwell at the bottom, then retract. */
const PHASE_SLAM_START = 0.4;
const PHASE_SLAM_END = 0.55;
const PHASE_DWELL_END = 0.62;
const STRIKE_COOLDOWN = 0.3;
const MIN_WALL_IMPACT = 260;

interface Ball extends Body {
  hue: number;
  cooldown: number;
}

const easeInOut = (s: number) => (s < 0.5 ? 2 * s * s : 1 - Math.pow(-2 * s + 2, 2) / 2);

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
  const bottomY = hh - p.minGap;
  /** Start part-way into the rest phase so the first strike lands after ~1 s. */
  const phaseOffset = Math.max(0, PHASE_SLAM_START - 1 / p.pressPeriod);

  let t = 0;
  let flash = 0;
  let presses = 0;
  let splits = 0;
  let launches = 0;
  let done = false;
  let plateY = restY; // y of the plate's bottom (striking) surface
  let atBottom = false;
  let balls: Ball[] = [];

  for (let i = 0; i < p.startBalls; i++) {
    balls.push({
      x: rng.range(-hw + p.ballRadius, hw - p.ballRadius),
      y: rng.range(restY + p.ballRadius + 20, hh - p.ballRadius),
      vx: rng.range(-250, 250),
      vy: rng.range(-200, 100),
      r: p.ballRadius,
      hue: p.hue + i * p.startHueStep,
      cooldown: 0,
    });
  }

  const plateAt = (time: number): number => {
    const u = (time / p.pressPeriod + phaseOffset) % 1;
    if (u < PHASE_SLAM_START) return restY;
    if (u < PHASE_SLAM_END) {
      const s = (u - PHASE_SLAM_START) / (PHASE_SLAM_END - PHASE_SLAM_START);
      return restY + (bottomY - restY) * s * s; // accelerating slam
    }
    if (u < PHASE_DWELL_END) return bottomY;
    const s = (u - PHASE_DWELL_END) / (1 - PHASE_DWELL_END);
    return bottomY + (restY - bottomY) * easeInOut(s);
  };

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 3);
    const prevPlate = plateY;
    plateY = plateAt(t);
    const plateVy = (plateY - prevPlate) / dt;

    const reachedBottom = plateY >= bottomY - 0.01;
    if (reachedBottom && !atBottom) {
      presses++;
      flash = 1;
      ev.push({t, sfx: 'press', volume: 1, priority: 4});
    }
    atBottom = reachedBottom;

    for (const b of balls) {
      b.vy += p.gravity * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.cooldown -= dt;
    }
    collideAllBodies(balls, p.ballRadius * 2 + 2, undefined, p.ballRestitution);

    const next: Ball[] = [];
    let i = 0;
    const roomFor = (extra: number) => next.length + (balls.length - i - 1) + extra <= p.maxBalls;

    for (i = 0; i < balls.length; i++) {
      const b = balls[i];

      // --- Chamber walls & floor ------------------------------------------
      let wallImpact = 0;
      if (b.x < -hw + b.r && b.vx < 0) {
        b.x = -hw + b.r;
        wallImpact = Math.max(wallImpact, -b.vx);
        b.vx = -b.vx * p.wallRestitution;
      } else if (b.x > hw - b.r && b.vx > 0) {
        b.x = hw - b.r;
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
        ev.push({t, sfx: noteSfx(12 - Math.floor(b.r / 4)), volume: clamp(wallImpact / 2500, 0.1, 0.4), priority: 1});
      }

      // --- Plate ----------------------------------------------------------
      if (b.y - b.r < plateY) {
        const before = b.vy;
        b.y = Math.min(plateY + b.r, hh - b.r);
        if (b.vy < plateVy) b.vy = plateVy + (plateVy - before) * p.wallRestitution;
        const strike = plateVy > p.strikeSpeed && b.cooldown <= 0;
        if (strike) {
          const childR = b.r * p.splitScale;
          flash = 1;
          if (childR >= p.minRadius && roomFor(3)) {
            splits++;
            ev.push({t, sfx: 'split', volume: clamp(0.4 + b.r / 50, 0.4, 1), priority: 3});
            for (let k = -1; k <= 1; k++) {
              next.push({
                x: clamp(b.x + k * childR * 1.1, -hw + childR, hw - childR),
                y: Math.min(plateY + childR + 1, hh - childR),
                vx: b.vx + k * p.launchSpeed * rng.range(0.7, 1.1),
                vy: plateVy + rng.range(150, 450),
                r: childR,
                hue: p.sparkHue < 0 ? b.hue + k * 40 : p.sparkHue + k * 30,
                cooldown: STRIKE_COOLDOWN,
              });
            }
            continue;
          }
          launches++;
          ev.push({t, sfx: 'whoosh', volume: 0.55, priority: 2});
          const dir = b.x === 0 ? rng.sign() : Math.sign(b.x);
          b.vx += dir * p.launchSpeed * rng.range(0.8, 1.2);
          b.vy = plateVy + rng.range(100, 300);
          b.cooldown = STRIKE_COOLDOWN;
        }
      }
      capSpeed(b, p.maxSpeed);
      next.push(b);
    }
    balls = next;

    if (!done && balls.length >= p.maxBalls - 2) {
      done = true;
      ev.push({t, sfx: 'finish', volume: 1, priority: 10});
    }
  };

  const snapshot = (): FrameSnapshot => {
    const plateMid = r1(plateY - p.plateThickness / 2);
    return {
      arena: {kind: 'rect', hw, hh},
      balls: flattenBodies(balls),
      segments: [],
      flash: r1(flash),
      hud: [
        {label: 'BODIES', value: String(balls.length), accent: true},
        {label: 'PRESSES', value: String(presses)},
        {label: 'SPLITS', value: String(splits)},
        {label: 'LAUNCHES', value: String(launches)},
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
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};

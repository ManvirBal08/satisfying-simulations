/**
 * Rule 14 – Galton Board: "Every peg is a coin flip. A bell curve appears."
 *
 * Balls drop one after another from a funnel onto a triangle of pegs. Each
 * peg is a fair coin flip: the ball hops and is steered to land on the left
 * or right peg of the next row (seeded RNG, so the run is reproducible).
 * After the last row it drops into one of the bins, and the stacks grow into
 * a binomial "bell curve". The rule completes when every ball has settled.
 *
 * Cheap at high counts: balls ghost through each other in the peg field
 * (they are spaced out in time anyway) and only collide inside the bins;
 * once a ball has settled it freezes into FramesFile.persistent and is drawn
 * from there, so frames only store the balls still in motion.
 */
import {clamp, r1, Rng} from '../engine/math';
import {
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {EventBuffer, flattenBodies} from './common';

export const GALTON_BOARD_RULE: RuleText = {
  lead: 'Every peg is a coin flip.',
  punch: 'A bell curve appears.',
};

export interface GaltonBoardParams {
  balls: number;
  /** Balls released per second – tuned at bake time. */
  spawnRate: number;
  rows: number;
  pegSpacingX: number;
  pegSpacingY: number;
  pegRadius: number;
  /** World y of the first (single-peg) row. */
  topY: number;
  ballRadius: number;
  gravity: number;
  /** Upward hop given by each peg (px/s). */
  hop: number;
  /** Chamber half-height; the floor of the bins is at +halfHeight. */
  halfHeight: number;
  hue: number;
}

export const GALTON_BOARD_DEFAULTS: GaltonBoardParams = {
  balls: 240,
  spawnRate: 11,
  rows: 12,
  pegSpacingX: 52,
  pegSpacingY: 44,
  pegRadius: 4,
  topY: -300,
  ballRadius: 7,
  gravity: 1400,
  hop: 90,
  halfHeight: 470,
  hue: 0,
};

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  hue: number;
  /** Last peg row that flipped this ball (-1 = none yet). */
  row: number;
  /** Bin index once it has dropped below the pegs (-1 = still falling through). */
  bin: number;
  /** Seconds spent nearly still / in the bin, for freezing. */
  still: number;
  inBin: number;
}

/** Settled ball (infinite mass). */
interface Frozen {
  x: number;
  y: number;
  r: number;
}

const FREEZE_SPEED = 30;
const FREEZE_AFTER = 0.18;
const FORCE_FREEZE_AFTER = 2.5;

export const createGaltonBoard = (seed: number, params: Partial<GaltonBoardParams> = {}): Simulation => {
  const p: GaltonBoardParams = {...GALTON_BOARD_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const ev = new EventBuffer();
  const dx = p.pegSpacingX;
  const dy = p.pegSpacingY;
  const r = p.ballRadius;
  const bins = p.rows + 1;
  const hw = (bins / 2) * dx;
  const floorY = p.halfHeight;
  const binTop = p.topY + (p.rows - 1) * dy + dy * 0.9;
  const spawnY = p.topY - 100;
  const contact = r + p.pegRadius;

  const pegX = (k: number, j: number) => (j - k / 2) * dx;
  const pegY = (k: number) => p.topY + k * dy;
  const binCentre = (i: number) => (i - p.rows / 2) * dx;
  const binLeft = (i: number) => binCentre(i) - dx / 2;

  let t = 0;
  let flash = 0;
  let spawned = 0;
  let spawnClock = 0;
  let done = false;
  let falling: Ball[] = [];
  const frozenByBin: Frozen[][] = Array.from({length: bins}, () => []);
  const persistent: number[] = [];

  /** Time for a body at height y moving with vy to reach yTarget under gravity. */
  const fallTime = (y: number, vy: number, yTarget: number) => {
    const g = p.gravity;
    const disc = vy * vy + 2 * g * Math.max(0, yTarget - y);
    return Math.max(0.02, (-vy + Math.sqrt(disc)) / g);
  };

  /** Coin flip on peg (k, j): hop and steer to the top of the next row's left/right peg (or a bin). */
  const flip = (b: Ball, k: number, j: number) => {
    const px = pegX(k, j);
    const py = pegY(k);
    const dir = rng.float() < 0.5 ? -1 : 1;
    // Sit the ball on the peg.
    const ox = b.x - px;
    const oy = b.y - py;
    const d = Math.hypot(ox, oy) || 1;
    b.x = px + (ox / d) * contact;
    b.y = py + (oy / d) * contact;
    b.vy = -p.hop;
    const targetX = px + (dir * dx) / 2;
    const targetY = k + 1 < p.rows ? pegY(k + 1) - contact * 0.92 : binTop + r;
    b.vx = (targetX - b.x) / fallTime(b.y, b.vy, targetY);
    b.row = k;
    ev.push({t, sfx: noteSfx(14 - k), volume: 0.2, priority: 1});
  };

  const freeze = (b: Ball) => {
    frozenByBin[b.bin].push({x: b.x, y: b.y, r: b.r});
    persistent.push(r1(b.x), r1(b.y), r1(b.r), Math.round(((b.hue % 360) + 360) % 360));
  };

  /** Push a moving ball out of a settled one and kill most of the normal velocity. */
  const restOn = (b: Ball, f: Frozen) => {
    const ox = b.x - f.x;
    const oy = b.y - f.y;
    const minD = b.r + f.r;
    const d2 = ox * ox + oy * oy;
    if (d2 >= minD * minD) return false;
    const d = Math.sqrt(d2) || 1e-6;
    const nx = d2 > 0 ? ox / d : 0;
    const ny = d2 > 0 ? oy / d : -1;
    b.x = f.x + nx * minD;
    b.y = f.y + ny * minD;
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      b.vx -= 1.3 * vn * nx;
      b.vy -= 1.3 * vn * ny;
    }
    return ny < -0.3; // resting on top of it
  };

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 2.5);

    // --- Release from the funnel ---------------------------------------------
    spawnClock += dt * p.spawnRate;
    while (spawnClock >= 1 && spawned < p.balls) {
      spawnClock -= 1;
      falling.push({
        x: rng.range(-3, 3),
        y: spawnY,
        vx: 0,
        vy: 0,
        r,
        hue: p.hue + (spawned / p.balls) * 330,
        row: -1,
        bin: -1,
        still: 0,
        inBin: 0,
      });
      spawned++;
    }

    const next: Ball[] = [];
    for (const b of falling) {
      b.vy += p.gravity * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      if (b.bin < 0) {
        // --- Peg field: every peg is a coin flip ---------------------------
        const k = Math.round((b.y - p.topY) / dy);
        if (k >= 0 && k < p.rows && k !== b.row) {
          const j = Math.round(b.x / dx + k / 2);
          if (j >= 0 && j <= k) {
            const ox = b.x - pegX(k, j);
            const oy = b.y - pegY(k);
            if (ox * ox + oy * oy < contact * contact) flip(b, k, j);
          }
        }
        if (b.y > binTop - r) {
          b.bin = clamp(Math.round(b.x / dx + p.rows / 2), 0, bins - 1);
        }
        next.push(b);
        continue;
      }

      // --- In a bin: walls, floor, settled balls -----------------------------
      b.inBin += dt;
      const left = binLeft(b.bin) + 1.5 + b.r;
      const right = binLeft(b.bin) + dx - 1.5 - b.r;
      if (b.x < left) {
        b.x = left;
        if (b.vx < 0) b.vx = -b.vx * 0.3;
      } else if (b.x > right) {
        b.x = right;
        if (b.vx > 0) b.vx = -b.vx * 0.3;
      }
      let resting = false;
      if (b.y > floorY - b.r) {
        b.y = floorY - b.r;
        if (b.vy > 0) b.vy = -b.vy * 0.25;
        resting = true;
      }
      for (const f of frozenByBin[b.bin]) if (restOn(b, f)) resting = true;
      b.vx *= 0.995;

      const speed = Math.hypot(b.vx, b.vy);
      b.still = resting && speed < FREEZE_SPEED ? b.still + dt : 0;
      if (b.still >= FREEZE_AFTER || b.inBin >= FORCE_FREEZE_AFTER) {
        freeze(b);
        continue;
      }
      next.push(b);
    }
    falling = next;

    // Moving balls in the same bin push each other apart (a handful at most).
    for (let i = 0; i < falling.length; i++) {
      const a = falling[i];
      if (a.bin < 0) continue;
      for (let j = i + 1; j < falling.length; j++) {
        const c = falling[j];
        if (c.bin !== a.bin) continue;
        const ox = c.x - a.x;
        const oy = c.y - a.y;
        const minD = a.r + c.r;
        const d2 = ox * ox + oy * oy;
        if (d2 >= minD * minD || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const push = (minD - d) / 2;
        a.x -= (ox / d) * push;
        a.y -= (oy / d) * push;
        c.x += (ox / d) * push;
        c.y += (oy / d) * push;
      }
    }

    if (!done && spawned >= p.balls && falling.length === 0) {
      done = true;
      flash = 1;
      ev.push({t, sfx: 'finish', volume: 1, priority: 10});
    }
  };

  // --- Static geometry: pegs (tiny octagons), bin walls, funnel ---------------
  const staticPaths: number[][] = [];
  for (let k = 0; k < p.rows; k++) {
    for (let j = 0; j <= k; j++) {
      const path: number[] = [];
      for (let s = 0; s <= 8; s++) {
        const a = (s / 8) * Math.PI * 2;
        path.push(r1(pegX(k, j) + Math.cos(a) * 2.5), r1(pegY(k) + Math.sin(a) * 2.5));
      }
      staticPaths.push(path);
    }
  }
  for (let i = 1; i < bins; i++) staticPaths.push([binLeft(i), r1(binTop), binLeft(i), floorY]);
  staticPaths.push([-170, -p.halfHeight, -16, spawnY + 8]);
  staticPaths.push([170, -p.halfHeight, 16, spawnY + 8]);

  const snapshot = (): FrameSnapshot => ({
    arena: {kind: 'rect', hw, hh: p.halfHeight},
    balls: flattenBodies(falling),
    segments: [],
    flash: r1(flash),
    hud: [{label: 'DROPPED', value: String(spawned), accent: true}],
    done,
    persistentCount: persistent.length / 4,
  });

  return {
    step,
    snapshot,
    drainEvents: () => ev.drain(),
    persistent: () => persistent,
    staticPaths: () => staticPaths,
    trailFrames: 5,
    // The settled pile is dense; full bloom would wash it out to white.
    bloom: 0.5,
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};

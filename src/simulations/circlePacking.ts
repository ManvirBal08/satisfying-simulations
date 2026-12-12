/**
 * Circle Packing – "Circles grow until they touch. Then they freeze."
 *
 * Seeds appear at random free points inside a circular arena and grow at a
 * constant rate. The instant a growing circle would touch another circle or
 * the arena edge it is clamped to exact contact and frozen. The spawn rate
 * escalates over time until no free space is left (or the cap is hit).
 *
 * Optimisations for high counts:
 *  - Frozen circles never move, so they are emitted once into the
 *    FramesFile `persistent` list; each frame only stores the growing ones
 *    plus a `persistentCount`.
 *  - A uniform spatial hash grid makes every touch/spawn test O(local).
 */
import {r1, Rng} from '../engine/math';
import {
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {EventBuffer, flattenBodies, type HueBody} from './common';

export const CIRCLE_PACKING_RULE: RuleText = {
  index: 5,
  name: 'CONTACT LOCK',
  line1: 'Discs expand until contact,',
  line2: 'then lock in place.',
  doneLabel: 'CAP REACHED',
};

export interface CirclePackingParams {
  arenaRadius: number;
  /** Spawns per second at t = 0 – tuned at bake time. */
  spawnRate: number;
  /** Spawn rate grows by this many "base rates" every second. */
  spawnAcceleration: number;
  /** Radial growth in px/s. */
  growthRate: number;
  /** Minimum clearance a seed needs to be placed. */
  minClearance: number;
  maxCircles: number;
  hue: number;
  /** Hue shift per px of final radius. */
  hueSpread: number;
}

export const CIRCLE_PACKING_DEFAULTS: CirclePackingParams = {
  arenaRadius: 470,
  spawnRate: 3,
  spawnAcceleration: 0.25,
  growthRate: 55,
  minClearance: 3,
  maxCircles: 1400,
  hue: 200,
  hueSpread: 2.2,
};

const CELL = 32;
const SPAWN_TRIES = 30;
/** Consecutive failed spawns that mean "the arena is full". */
const FULL_AFTER_FAILS = 60;

interface Circle extends HueBody {
  growing: boolean;
}

/** Spatial hash over frozen circles. Big circles are inserted into every cell they cover. */
class Grid {
  private cells = new Map<number, Circle[]>();
  private key(ix: number, iy: number): number {
    return (ix + 1024) * 4096 + (iy + 1024);
  }
  insert(c: Circle): void {
    const x0 = Math.floor((c.x - c.r) / CELL);
    const x1 = Math.floor((c.x + c.r) / CELL);
    const y0 = Math.floor((c.y - c.r) / CELL);
    const y1 = Math.floor((c.y + c.r) / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iy = y0; iy <= y1; iy++) {
        const k = this.key(ix, iy);
        const list = this.cells.get(k);
        if (list) list.push(c);
        else this.cells.set(k, [c]);
      }
    }
  }
  /** Smallest (distance to edge) of any frozen circle within `reach` of (x, y). */
  clearance(x: number, y: number, reach: number): number {
    let best = Infinity;
    const x0 = Math.floor((x - reach) / CELL);
    const x1 = Math.floor((x + reach) / CELL);
    const y0 = Math.floor((y - reach) / CELL);
    const y1 = Math.floor((y + reach) / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iy = y0; iy <= y1; iy++) {
        const list = this.cells.get(this.key(ix, iy));
        if (!list) continue;
        for (const c of list) {
          const d = Math.hypot(x - c.x, y - c.y) - c.r;
          if (d < best) best = d;
        }
      }
    }
    return best;
  }
}

export const createCirclePacking = (
  seed: number,
  params: Partial<CirclePackingParams> = {},
): Simulation => {
  const p: CirclePackingParams = {...CIRCLE_PACKING_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const R = p.arenaRadius;
  const ev = new EventBuffer();
  const grid = new Grid();

  let t = 0;
  let flash = 0;
  let spawnAccumulator = 0;
  let failStreak = 0;
  let frozenArea = 0;
  let done = false;
  let growing: Circle[] = [];
  const frozen: Circle[] = [];
  const persistent: number[] = [];

  /** Distance from (x, y) to the nearest obstacle edge (arena, frozen or growing). */
  const freeSpace = (x: number, y: number, self: Circle | null, reach: number): number => {
    let best = R - Math.hypot(x, y);
    best = Math.min(best, grid.clearance(x, y, reach));
    for (const g of growing) {
      if (g === self) continue;
      best = Math.min(best, Math.hypot(x - g.x, y - g.y) - g.r);
    }
    return best;
  };

  const trySpawn = (): boolean => {
    for (let i = 0; i < SPAWN_TRIES; i++) {
      const a = rng.angle();
      const d = R * Math.sqrt(rng.float());
      const x = Math.cos(a) * d;
      const y = Math.sin(a) * d;
      if (freeSpace(x, y, null, p.minClearance + CELL) >= p.minClearance) {
        growing.push({x, y, r: 1, hue: p.hue, growing: true});
        return true;
      }
    }
    return false;
  };

  const freeze = (c: Circle) => {
    c.growing = false;
    c.hue = p.hue + c.r * p.hueSpread;
    frozen.push(c);
    grid.insert(c);
    persistent.push(r1(c.x), r1(c.y), r1(c.r), Math.round(((c.hue % 360) + 360) % 360));
    frozenArea += Math.PI * c.r * c.r;
    if (c.r > 40) flash = Math.max(flash, Math.min(1, c.r / 120));
    // Big circles ring low, small ones ring high.
    ev.push({
      t,
      sfx: c.r > 90 ? 'freeze' : noteSfx(14 - Math.min(14, Math.floor(c.r / 6))),
      volume: Math.min(1, 0.25 + c.r / 120),
      priority: c.r > 90 ? 3 : 1 + c.r / 200,
    });
  };

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 3);

    // --- Grow, freezing on contact -----------------------------------------
    const stillGrowing: Circle[] = [];
    for (const c of growing) {
      const target = c.r + p.growthRate * dt;
      const limit = freeSpace(c.x, c.y, c, target + CELL);
      if (target >= limit) {
        c.r = Math.max(0.5, limit);
        freeze(c);
      } else {
        c.r = target;
        stillGrowing.push(c);
      }
    }
    growing = stillGrowing;

    // --- Escalating spawns ----------------------------------------------------
    if (!done) {
      spawnAccumulator += p.spawnRate * (1 + p.spawnAcceleration * t) * dt;
      while (spawnAccumulator >= 1) {
        spawnAccumulator -= 1;
        if (frozen.length + growing.length >= p.maxCircles) break;
        if (trySpawn()) failStreak = 0;
        else failStreak++;
      }
      if (failStreak >= FULL_AFTER_FAILS || frozen.length + growing.length >= p.maxCircles) {
        done = true;
        flash = 1;
        ev.push({t, sfx: 'finish', volume: 1, priority: 10});
      }
    }
  };

  const snapshot = (): FrameSnapshot => ({
    arena: {kind: 'circle', r: R},
    balls: flattenBodies(growing),
    segments: [],
    flash: r1(flash),
    hud: [
      {label: 'DISCS', value: String(frozen.length + growing.length), accent: true},
      {label: 'EXPANDING', value: String(growing.length)},
      {label: 'COVERAGE', value: `${((frozenArea / (Math.PI * R * R)) * 100).toFixed(1)}%`},
    ],
    done,
    persistentCount: frozen.length,
  });

  return {
    step,
    snapshot,
    drainEvents: () => ev.drain(),
    persistent: () => persistent,
    trailFrames: 0,
    ballStyle: 'ring',
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};

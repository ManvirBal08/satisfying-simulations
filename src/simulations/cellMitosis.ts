/**
 * Rule 10 – Mitosis: "Every cell divides until full."
 *
 * One glowing cell sits in a round dish. It grows, then divides: the parent
 * splits into two daughters of half its area that start overlapping and
 * visibly pinch apart. Every daughter grows and divides again on its own
 * (slightly jittered) clock, so the population doubles each generation until
 * 2^generations cells pack the dish.
 *
 * Each generation's adult size is a touch smaller than its parent's, so the
 * dish starts with one large cell and ends tightly packed with many small ones.
 *
 * Physics is overdamped: no momentum, cells only drift gently and push
 * apart (grid-based overlap relaxation from common.ts), plus a hard dish wall.
 * Hard cap: `maxCells` bodies.
 */
import {clamp, r1, Rng} from '../engine/math';
import {
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {EventBuffer, flattenBodies, relaxOverlaps} from './common';

export const CELL_MITOSIS_RULE: RuleText = {
  lead: 'Every cell divides',
  punch: 'until full.',
};

export interface CellMitosisParams {
  dishRadius: number;
  /** Adult radius of the last generation (px). */
  finalRadius: number;
  /** Rounds of division: the dish fills with 2^generations cells. */
  generations: number;
  /** Adult radius ratio parent : child (1 = same size, √2 = no regrowth). */
  generationShrink: number;
  /** Mean seconds between a cell's birth and its division – tuned at bake time. */
  divisionPeriod: number;
  /** ± fraction of random variation in each cell's division period. */
  periodJitter: number;
  /** Seconds the two daughters take to pinch fully apart. */
  pinchSeconds: number;
  /** Daughters start this fraction of their radius apart. */
  pinchStart: number;
  /** Hard entity cap. */
  maxCells: number;
  /** Fraction of each overlap removed per relaxation pass. */
  relaxStiffness: number;
  relaxPasses: number;
  /** Speed of the gentle random drift (px/s). */
  drift: number;
  /** Hue shift between sister cells. */
  hueSpread: number;
  hue: number;
}

export const CELL_MITOSIS_DEFAULTS: CellMitosisParams = {
  dishRadius: 470,
  finalRadius: 24,
  generations: 8,
  generationShrink: 1.19,
  divisionPeriod: 2.8,
  periodJitter: 0.2,
  pinchSeconds: 0.55,
  pinchStart: 0.25,
  maxCells: 256,
  relaxStiffness: 0.35,
  relaxPasses: 2,
  drift: 14,
  hueSpread: 26,
  hue: 20,
};

interface Cell {
  id: number;
  x: number;
  y: number;
  r: number;
  hue: number;
  gen: number;
  age: number;
  period: number;
  rBirth: number;
  rAdult: number;
  /** Sister cell while the pair is still pinching apart. */
  sister: Cell | null;
  pinchT0: number;
  pinchD0: number;
  /** Fallback separation axis if the pair centres coincide. */
  ax: number;
  ay: number;
  /** Drift noise: two frequencies and phases. */
  fx: number;
  fy: number;
  px: number;
  py: number;
}

const easeInOut = (s: number) => (s < 0.5 ? 2 * s * s : 1 - Math.pow(-2 * s + 2, 2) / 2);

export const createCellMitosis = (seed: number, params: Partial<CellMitosisParams> = {}): Simulation => {
  const p: CellMitosisParams = {...CELL_MITOSIS_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const R = p.dishRadius;
  const ev = new EventBuffer();
  const fullCount = Math.min(p.maxCells, Math.pow(2, p.generations));
  const adultRadius = (gen: number) => p.finalRadius * Math.pow(p.generationShrink, p.generations - gen);

  let t = 0;
  let flash = 0;
  let divisions = 0;
  let done = false;
  let nextId = 0;

  const newCell = (x: number, y: number, r: number, gen: number, hue: number, age: number): Cell => ({
    id: nextId++,
    x,
    y,
    r,
    hue,
    gen,
    age,
    period: p.divisionPeriod * (1 + p.periodJitter * rng.range(-1, 1)),
    rBirth: r,
    rAdult: adultRadius(gen),
    sister: null,
    pinchT0: 0,
    pinchD0: 0,
    ax: 1,
    ay: 0,
    fx: rng.range(0.6, 1.4),
    fy: rng.range(0.6, 1.4),
    px: rng.angle(),
    py: rng.angle(),
  });

  // The founder starts half-way through its first cycle so it divides early.
  const founderR = adultRadius(0);
  const founder = newCell(0, 0, founderR, 0, p.hue, 0);
  founder.rBirth = (founderR * p.generationShrink) / Math.SQRT2;
  founder.age = founder.period * 0.55;
  let cells: Cell[] = [founder];

  const divide = (c: Cell, out: Cell[]) => {
    const a = rng.angle();
    const ax = Math.cos(a);
    const ay = Math.sin(a);
    const rb = c.r / Math.SQRT2; // half the area each
    const d0 = rb * p.pinchStart;
    const gen = c.gen + 1;
    const dh = p.hueSpread * rng.range(0.6, 1);
    const a1 = newCell(c.x - (ax * d0) / 2, c.y - (ay * d0) / 2, rb, gen, c.hue - dh, 0);
    const a2 = newCell(c.x + (ax * d0) / 2, c.y + (ay * d0) / 2, rb, gen, c.hue + dh, 0);
    a1.sister = a2;
    a2.sister = a1;
    a1.pinchT0 = a2.pinchT0 = t;
    a1.pinchD0 = a2.pinchD0 = d0;
    a1.ax = a2.ax = ax;
    a1.ay = a2.ay = ay;
    out.push(a1, a2);
    divisions++;

    // Big early divisions get a pop and an arena pulse; later ones a rising note.
    if (c.gen < 3) {
      flash = Math.max(flash, 0.6 - c.gen * 0.15);
      ev.push({t, sfx: 'split', volume: clamp(0.95 - c.gen * 0.2, 0.4, 1), priority: 3});
    } else {
      ev.push({t, sfx: noteSfx(c.gen * 2 + (divisions % 3) - 4), volume: clamp(0.85 - c.gen * 0.07, 0.3, 0.8), priority: 2});
    }
  };

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 2.5);

    // --- Growth, drift and division ------------------------------------------
    const next: Cell[] = [];
    let count = cells.length;
    for (const c of cells) {
      c.age += dt;
      const g = clamp(c.age / c.period, 0, 1);
      c.r = c.rBirth + (c.rAdult - c.rBirth) * g;
      c.x += p.drift * Math.sin(c.fx * t + c.px) * dt;
      c.y += p.drift * Math.sin(c.fy * t + c.py) * dt;
      const canDivide = c.age >= c.period && c.gen < p.generations && c.sister === null && count + 1 <= fullCount;
      if (canDivide) {
        divide(c, next);
        count++;
      } else {
        next.push(c);
      }
    }
    cells = next;

    // --- Sister pairs pinch apart over pinchSeconds ----------------------------
    for (const c of cells) {
      const s = c.sister;
      if (!s || s.sister !== c || c.id > s.id) continue; // handle each pair once
      const k = (t - c.pinchT0) / p.pinchSeconds;
      if (k >= 1) {
        c.sister = null;
        s.sister = null;
        continue;
      }
      let dx = s.x - c.x;
      let dy = s.y - c.y;
      let d = Math.hypot(dx, dy);
      if (d < 1e-6) {
        dx = c.ax;
        dy = c.ay;
        d = 1;
      }
      const rest = c.pinchD0 + (c.r + s.r - c.pinchD0) * easeInOut(k);
      const corr = ((rest - d) / d) * 0.5;
      c.x -= dx * corr;
      c.y -= dy * corr;
      s.x += dx * corr;
      s.y += dy * corr;
    }

    // --- Push overlapping cells apart, keep them in the dish ------------------
    let maxR = 0;
    for (const c of cells) maxR = Math.max(maxR, c.r);
    const pinching = (a: Cell, b: Cell) => a.sister === b;
    for (let i = 0; i < p.relaxPasses; i++) {
      relaxOverlaps(cells, maxR * 2 + 1, p.relaxStiffness, pinching);
      for (const c of cells) {
        const d = Math.hypot(c.x, c.y);
        const lim = R - c.r;
        if (d > lim) {
          c.x *= lim / d;
          c.y *= lim / d;
        }
      }
    }

    if (!done && cells.length >= fullCount) {
      done = true;
      flash = 1;
      ev.push({t, sfx: 'finish', volume: 1, priority: 10});
    }
  };

  const snapshot = (): FrameSnapshot => ({
    arena: {kind: 'circle', r: R},
    balls: flattenBodies(cells),
    segments: [],
    flash: r1(flash),
    hud: [],
    done,
    persistentCount: 0,
  });

  return {
    step,
    snapshot,
    drainEvents: () => ev.drain(),
    trailFrames: 0,
    ballStyle: 'cell',
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};

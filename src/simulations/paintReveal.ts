/**
 * Rule 12 – Reveal: "One orb carves the hidden canvas."
 *
 * A wide rectangular canvas is covered by a dark matte. A single fast orb
 * bounces around at constant speed; everywhere it passes, the matte is carved
 * away to reveal a rainbow gradient underneath. Each wall bounce jitters the
 * reflection a little and, among a few jittered candidates, prefers the
 * direction that crosses the most still-hidden canvas, so the last patches
 * get hunted down. The rule completes at `targetCoverage`.
 *
 * The hidden canvas is the arena inset by the orb radius – exactly the area
 * the orb's centre can sweep – so every part of it is reachable and the orb's
 * body overhangs a thin dark frame between the canvas and the wall.
 *
 * Output: the carved path is a list of stamp circles in FramesFile.persistent
 * (persistentMode 'revealMask'); each frame only stores the orb and a count.
 * Coverage is tracked on a fine grid. A stamp is only recorded if it touches a
 * grid cell that is not yet fully revealed, so the stamp list (and render
 * cost) is bounded by the canvas area, never by the run time. Hard cap:
 * `maxStamps`.
 */
import {clamp, r1, Rng} from '../engine/math';
import {
  type FrameSnapshot,
  noteSfx,
  NOTE_COUNT,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {EventBuffer} from './common';

export const PAINT_REVEAL_RULE: RuleText = {
  lead: 'One orb carves',
  punch: 'the hidden canvas.',
};

export interface PaintRevealParams {
  /** Canvas half-width / half-height (px). */
  halfWidth: number;
  halfHeight: number;
  orbRadius: number;
  /** Constant orb speed (px/s) – tuned at bake time. */
  orbSpeed: number;
  /** Max random deviation of a wall reflection (degrees). */
  bounceJitter: number;
  /** Jittered reflection candidates scored per bounce. */
  bounceCandidates: number;
  /** Carved radius = orbRadius * stampScale. */
  stampScale: number;
  /** A new stamp is considered every time the orb moves this fraction of its radius. */
  stampSpacing: number;
  /** Coverage grid cell size (px). */
  coverageCell: number;
  targetCoverage: number;
  maxStamps: number;
  /** Orb hue = hueSpan × its x position across the canvas (matches the gradient). */
  hueSpan: number;
}

export const PAINT_REVEAL_DEFAULTS: PaintRevealParams = {
  halfWidth: 760,
  halfHeight: 430,
  orbRadius: 40,
  orbSpeed: 1800,
  bounceJitter: 16,
  bounceCandidates: 5,
  stampScale: 1.15,
  stampSpacing: 0.35,
  coverageCell: 6,
  targetCoverage: 0.96,
  maxStamps: 12000,
  hueSpan: (360 * 6) / 7,
};

export const createPaintReveal = (seed: number, params: Partial<PaintRevealParams> = {}): Simulation => {
  const p: PaintRevealParams = {...PAINT_REVEAL_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const ev = new EventBuffer();
  const hw = p.halfWidth;
  const hh = p.halfHeight;
  const r = p.orbRadius;
  const stampR = r * p.stampScale;
  const jitter = (p.bounceJitter * Math.PI) / 180;

  // --- Coverage grid over the canvas: a cell counts once it is entirely inside one stamp
  const cw = hw - r;
  const ch = hh - r;
  const cell = p.coverageCell;
  const cols = Math.ceil((2 * cw) / cell);
  const rows = Math.ceil((2 * ch) / cell);
  const covered = new Uint8Array(cols * rows);
  const halfDiag = (cell * Math.SQRT2) / 2;
  let coveredCount = 0;
  const cellCentre = (i: number) => -cw + (i + 0.5) * cell;
  const cellCentreY = (j: number) => -ch + (j + 0.5) * cell;
  const colOf = (x: number) => clamp(Math.floor((x + cw) / cell), 0, cols - 1);
  const rowOf = (y: number) => clamp(Math.floor((y + ch) / cell), 0, rows - 1);

  /** Does a stamp here touch any cell that is not yet fully revealed? */
  const revealsSomething = (x: number, y: number): boolean => {
    const reach = stampR + halfDiag;
    const reach2 = reach * reach;
    for (let j = rowOf(y - reach); j <= rowOf(y + reach); j++) {
      const cy = cellCentreY(j) - y;
      for (let i = colOf(x - reach); i <= colOf(x + reach); i++) {
        if (covered[j * cols + i]) continue;
        const cx = cellCentre(i) - x;
        if (cx * cx + cy * cy <= reach2) return true;
      }
    }
    return false;
  };
  const markStamp = (x: number, y: number) => {
    const inner = stampR - halfDiag;
    const inner2 = inner * inner;
    for (let j = rowOf(y - inner); j <= rowOf(y + inner); j++) {
      const cy = cellCentreY(j) - y;
      for (let i = colOf(x - inner); i <= colOf(x + inner); i++) {
        const k = j * cols + i;
        if (covered[k]) continue;
        const cx = cellCentre(i) - x;
        if (cx * cx + cy * cy <= inner2) {
          covered[k] = 1;
          coveredCount++;
        }
      }
    }
  };
  const isHidden = (x: number, y: number) => covered[rowOf(y) * cols + colOf(x)] === 0;

  // --- Orb -------------------------------------------------------------------
  let t = 0;
  let flash = 0;
  let done = false;
  let bounces = 0;
  let milestone = 0;
  const startAngle = rng.range(0.35, 0.65) + (rng.float() < 0.5 ? 0 : Math.PI / 2);
  const orb = {x: rng.range(-hw * 0.5, hw * 0.5), y: rng.range(-hh * 0.5, hh * 0.5), vx: 0, vy: 0};
  orb.vx = Math.cos(startAngle) * p.orbSpeed;
  orb.vy = Math.sin(startAngle) * p.orbSpeed;

  const stamps: number[] = [];
  let lastStampX = Infinity;
  let lastStampY = Infinity;
  const tryStamp = () => {
    if (stamps.length / 4 >= p.maxStamps) return;
    const moved = Math.hypot(orb.x - lastStampX, orb.y - lastStampY);
    if (moved < r * p.stampSpacing) return;
    lastStampX = orb.x;
    lastStampY = orb.y;
    if (!revealsSomething(orb.x, orb.y)) return;
    stamps.push(r1(orb.x), r1(orb.y), r1(stampR), 0);
    markStamp(orb.x, orb.y);
  };
  tryStamp();

  /** Hidden canvas along a ray from (x, y) until it leaves the playable area. */
  const scoreDirection = (x: number, y: number, a: number): number => {
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const nx = -uy * r * 0.6;
    const ny = ux * r * 0.6;
    let score = 0;
    for (let s = r; s < 2400; s += 20) {
      const px = x + ux * s;
      const py = y + uy * s;
      if (Math.abs(px) > hw - r || Math.abs(py) > hh - r) break;
      if (isHidden(px, py)) score += 2;
      if (isHidden(px + nx, py + ny)) score++;
      if (isHidden(px - nx, py - ny)) score++;
    }
    return score;
  };

  /** Reflect off the wall(s) with normal (sx, sy), then pick the best jittered direction. */
  const bounce = (sx: number, sy: number) => {
    if (sx !== 0) orb.vx = -orb.vx;
    if (sy !== 0) orb.vy = -orb.vy;
    const base = Math.atan2(orb.vy, orb.vx);
    let best = base;
    let bestScore = -1;
    for (let k = 0; k < p.bounceCandidates; k++) {
      let a = base + rng.range(-jitter, jitter);
      // Never leave at a grazing angle (< 12° from the wall) – keeps it lively.
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const minC = Math.sin((12 * Math.PI) / 180);
      if (sx !== 0 && Math.abs(ux) < minC) a = Math.atan2(uy, Math.sign(-sx) * minC);
      if (sy !== 0 && Math.abs(uy) < minC) a = Math.atan2(Math.sign(-sy) * minC, ux);
      // Must point away from the wall it just hit.
      if ((sx !== 0 && Math.cos(a) * sx > 0) || (sy !== 0 && Math.sin(a) * sy > 0)) continue;
      const score = scoreDirection(orb.x, orb.y, a);
      if (score > bestScore) {
        bestScore = score;
        best = a;
      }
    }
    orb.vx = Math.cos(best) * p.orbSpeed;
    orb.vy = Math.sin(best) * p.orbSpeed;
    bounces++;

    // Every sound happens on a wall contact: a note per bounce, a chime when
    // this bounce is the first since another 10% of the canvas was revealed,
    // and the finish on the first bounce past the target.
    const coverage = coveredCount / covered.length;
    if (!done && coverage >= p.targetCoverage) {
      done = true;
      flash = 1;
      ev.push({t, sfx: 'finish', volume: 1, priority: 10});
      return;
    }
    const tenth = Math.floor(coverage * 10);
    if (tenth > milestone) {
      milestone = tenth;
      flash = Math.max(flash, 0.5);
      ev.push({t, sfx: 'converge', volume: clamp(0.45 + tenth * 0.05, 0.5, 0.9), priority: 4});
      return;
    }
    const xf = (orb.x + cw) / (2 * cw);
    const yf = (orb.y + ch) / (2 * ch);
    ev.push({t, sfx: noteSfx(Math.round(xf * (NOTE_COUNT - 1) * 0.7 + (1 - yf) * 4)), volume: 0.6, priority: 2});
  };

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 2.5);
    orb.x += orb.vx * dt;
    orb.y += orb.vy * dt;
    let sx = 0;
    let sy = 0;
    if (orb.x > hw - r) {
      orb.x = 2 * (hw - r) - orb.x;
      sx = 1;
    } else if (orb.x < -hw + r) {
      orb.x = 2 * (-hw + r) - orb.x;
      sx = -1;
    }
    if (orb.y > hh - r) {
      orb.y = 2 * (hh - r) - orb.y;
      sy = 1;
    } else if (orb.y < -hh + r) {
      orb.y = 2 * (-hh + r) - orb.y;
      sy = -1;
    }
    tryStamp();
    if (sx !== 0 || sy !== 0) bounce(sx, sy);
  };

  const snapshot = (): FrameSnapshot => ({
    arena: {kind: 'rect', hw, hh},
    balls: [r1(orb.x), r1(orb.y), r, Math.round(clamp((orb.x + cw) / (2 * cw), 0, 1) * p.hueSpan)],
    segments: [],
    flash: r1(flash),
    hud: [
      {label: 'REVEALED', value: `${Math.floor((coveredCount / covered.length) * 100)}%`, accent: true},
      {label: 'BOUNCES', value: String(bounces)},
    ],
    done,
    persistentCount: stamps.length / 4,
  });

  return {
    step,
    snapshot,
    drainEvents: () => ev.drain(),
    persistent: () => stamps,
    trailFrames: 10,
    persistentMode: 'revealMask',
    revealCanvas: {hw: cw, hh: ch},
    bloom: 0.35,
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};

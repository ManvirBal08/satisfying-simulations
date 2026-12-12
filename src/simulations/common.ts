/** Small helpers shared by every simulation module. */
import {type Body, collideBodies, r1} from '../engine/math';
import type {SimEvent} from '../engine/types';

export interface HueBody {
  x: number;
  y: number;
  r: number;
  hue: number;
}

/** Pack bodies into the flat [x, y, r, hue] layout used by frames.json. */
export const flattenBodies = (bodies: readonly HueBody[], out: number[] = []): number[] => {
  for (const b of bodies) out.push(r1(b.x), r1(b.y), r1(b.r), Math.round(((b.hue % 360) + 360) % 360));
  return out;
};

/** Collects events during substeps and hands them to the bake loop. */
export class EventBuffer {
  private events: SimEvent[] = [];
  push(e: SimEvent): void {
    this.events.push(e);
  }
  drain(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }
}

export const shapeName = (sides: number): string =>
  [
    'triangle',
    'square',
    'pentagon',
    'hexagon',
    'heptagon',
    'octagon',
    'nonagon',
    'decagon',
    'hendecagon',
    'dodecagon',
  ][sides - 3] ?? `${sides}-gon`;

/**
 * Uniform-grid broad-phase. Each body is bucketed by its centre; pairs are
 * only visited within the 3x3 neighbourhood, so cost stays ~linear in the
 * body count. `cellSize` must be ≥ the largest diameter. Visits each nearby
 * pair (i < j) once, in a fixed order, so callers stay deterministic.
 */
export const forEachNearbyPair = <T extends {x: number; y: number}>(
  bodies: readonly T[],
  cellSize: number,
  visit: (a: T, b: T) => void,
): void => {
  const buckets = new Map<number, number[]>();
  const keyOf = (ix: number, iy: number) => (ix + 2048) * 4096 + (iy + 2048);
  const cx = new Int32Array(bodies.length);
  const cy = new Int32Array(bodies.length);
  for (let i = 0; i < bodies.length; i++) {
    cx[i] = Math.floor(bodies[i].x / cellSize);
    cy[i] = Math.floor(bodies[i].y / cellSize);
    const k = keyOf(cx[i], cy[i]);
    const list = buckets.get(k);
    if (list) list.push(i);
    else buckets.set(k, [i]);
  }
  for (let i = 0; i < bodies.length; i++) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = buckets.get(keyOf(cx[i] + dx, cy[i] + dy));
        if (!list) continue;
        for (const j of list) {
          if (j <= i) continue;
          visit(bodies[i], bodies[j]);
        }
      }
    }
  }
};

/**
 * Ball-vs-ball collisions on the grid broad-phase (see forEachNearbyPair).
 * Calls `onImpact(a, b, impactSpeed)` for every pair that actually collided.
 */
export const collideAllBodies = <T extends Body>(
  bodies: readonly T[],
  cellSize: number,
  onImpact?: (a: T, b: T, impact: number) => void,
  restitution = 1,
): void => {
  forEachNearbyPair(bodies, cellSize, (a, b) => {
    const impact = collideBodies(a, b, restitution);
    if (impact > 0 && onImpact) onImpact(a, b, impact);
  });
};

/**
 * Overdamped overlap relaxation (no velocities): every overlapping pair is
 * pushed apart along its centre line by `stiffness` × the overlap, split in
 * inverse proportion to area so big bodies shove small ones. Pairs for which
 * `skip(a, b)` returns true are left alone (e.g. cells still pinching apart).
 * Returns the largest overlap found, in px.
 */
export const relaxOverlaps = <T extends {x: number; y: number; r: number}>(
  bodies: readonly T[],
  cellSize: number,
  stiffness: number,
  skip?: (a: T, b: T) => boolean,
): number => {
  let worst = 0;
  forEachNearbyPair(bodies, cellSize, (a, b) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const minD = a.r + b.r;
    const d2 = dx * dx + dy * dy;
    if (d2 >= minD * minD) return;
    if (skip && skip(a, b)) return;
    const d = Math.sqrt(d2) || 1e-6;
    const overlap = minD - d;
    worst = Math.max(worst, overlap);
    const nx = d2 > 0 ? dx / d : 1;
    const ny = d2 > 0 ? dy / d : 0;
    const wa = b.r * b.r;
    const wb = a.r * a.r;
    const push = (overlap * stiffness) / (wa + wb);
    a.x -= nx * push * wa;
    a.y -= ny * push * wa;
    b.x += nx * push * wb;
    b.y += ny * push * wb;
  });
  return worst;
};

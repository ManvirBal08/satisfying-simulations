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
 * Broad-phase ball-vs-ball collisions on a uniform grid. Each body is bucketed
 * by its centre; pairs are only tested within the 3x3 neighbourhood, so cost
 * stays ~linear in the body count. `cellSize` must be ≥ the largest diameter.
 * Calls `onImpact(a, b, impactSpeed)` for every pair that actually collided.
 */
export const collideAllBodies = <T extends Body>(
  bodies: readonly T[],
  cellSize: number,
  onImpact?: (a: T, b: T, impact: number) => void,
  restitution = 1,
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
          const impact = collideBodies(bodies[i], bodies[j], restitution);
          if (impact > 0 && onImpact) onImpact(bodies[i], bodies[j], impact);
        }
      }
    }
  }
};

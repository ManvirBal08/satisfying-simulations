/** Small helpers shared by every simulation module. */
import {r1} from '../engine/math';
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

/**
 * Rule 3 – "Every bounce adds one more side."
 *
 * A ball bounces under gravity inside a slowly rotating regular polygon.
 * Every wall bounce increments the side count (3 or 4 → ~48), so the arena
 * morphs from a triangle/square toward a circle. Reaching `targetSides`
 * ends the rule; the balls keep bouncing in the final shape.
 */
import {
  type Body,
  capSpeed,
  clamp,
  collideBodies,
  collideInsideConvexPolygon,
  r1,
  regularPolygon,
  Rng,
} from '../engine/math';
import {
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {EventBuffer, flattenBodies, shapeName} from './common';

export const POLYGON_MORPH_RULE: RuleText = {
  index: 3,
  name: 'VERTEX MORPH',
  line1: 'Each wall impact',
  line2: 'adds a vertex.',
  doneLabel: 'COMPLETE',
};

export interface PolygonMorphParams {
  startSides: number;
  targetSides: number;
  ballCount: number;
  ballRadius: number;
  circumradius: number;
  gravity: number;
  /** Arena rotation (rad/s). */
  omega: number;
  /** Velocity multiplier per wall bounce – tuned at bake time. */
  speedBoost: number;
  maxSpeed: number;
  hue: number;
}

export const POLYGON_MORPH_DEFAULTS: PolygonMorphParams = {
  startSides: 3,
  targetSides: 48,
  ballCount: 1,
  ballRadius: 24,
  circumradius: 450,
  gravity: 1400,
  omega: 0.35,
  speedBoost: 1.01,
  maxSpeed: 2400,
  hue: 45,
};

const MIN_IMPACT = 60;
/** A single ball can only add one side per this many seconds (kills double-counts). */
const BOUNCE_COOLDOWN = 0.05;

interface Ball extends Body {
  hue: number;
  cooldown: number;
}

export const createPolygonMorph = (
  seed: number,
  params: Partial<PolygonMorphParams> = {},
): Simulation => {
  const p: PolygonMorphParams = {...POLYGON_MORPH_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const ev = new EventBuffer();

  let t = 0;
  let sides = Math.round(p.startSides);
  let rotation = -Math.PI / 2 + rng.range(-0.3, 0.3);
  let bounces = 0;
  let flash = 0;
  let done = false;

  const balls: Ball[] = [];
  for (let i = 0; i < p.ballCount; i++) {
    const dir = rng.angle();
    const speed = rng.range(450, 700);
    balls.push({
      x: rng.range(-80, 80),
      y: rng.range(-120, 0),
      vx: Math.cos(dir) * speed,
      vy: Math.sin(dir) * speed,
      r: p.ballRadius,
      hue: p.hue + i * 110,
      cooldown: 0,
    });
  }

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 4);
    rotation += p.omega * dt;
    const verts = regularPolygon(sides, p.circumradius, rotation);

    for (const b of balls) {
      b.vy += p.gravity * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.cooldown -= dt;
    }
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) collideBodies(balls[i], balls[j]);
    }
    for (const b of balls) {
      const impact = collideInsideConvexPolygon(b, verts, 1, p.omega);
      if (impact < MIN_IMPACT || b.cooldown > 0) continue;
      b.cooldown = BOUNCE_COOLDOWN;
      bounces++;
      b.vx *= p.speedBoost;
      b.vy *= p.speedBoost;
      capSpeed(b, p.maxSpeed);
      const volume = clamp(impact / 1600, 0.3, 1);
      if (!done) {
        sides++;
        flash = 1;
        ev.push({t, sfx: noteSfx(sides - p.startSides - 1), volume, priority: 2});
        if (sides >= p.targetSides) {
          done = true;
          ev.push({t, sfx: 'finish', volume: 1, priority: 10});
        }
      } else {
        ev.push({t, sfx: noteSfx(bounces), volume: volume * 0.5, priority: 1});
      }
    }
  };

  const snapshot = (): FrameSnapshot => ({
    arena: {kind: 'polygon', r: p.circumradius, sides, rotation: Math.round(rotation * 1000) / 1000},
    balls: flattenBodies(balls),
    segments: [],
    flash: r1(flash),
    hud: [
      {label: 'VERTICES', value: String(sides), accent: true},
      {label: 'POLYGON', value: done ? 'near-circle' : shapeName(sides)},
      {label: 'IMPACTS', value: String(bounces)},
    ],
    done,
    persistentCount: 0,
  });

  return {
    step,
    snapshot,
    drainEvents: () => ev.drain(),
    trailFrames: 10,
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};
